import { presentNativeFile } from './platformFileActions.js';
import {
  Zip,
  ZipDeflate,
  ZipPassThrough,
  strFromU8,
  strToU8,
} from "fflate";
import { ArchiveError, BACKUP_ARCHIVE_LIMITS, readBoundedArchive } from './boundedZip.js';
import { validSessionFeedback } from './sessionFeedback.js';
import { canonicalBackupCounts, compareBackupCounts } from './backupCounts.js';
import {flexibleSessionStatus} from './flexibleWeek.js';
import {
  STORAGE_KEY,
  deserializeState,
  serializeState,
  saveSerializedState,
} from "./domain.js";
import { inspectStorageProtection, withStorageTransaction } from './localStateStorage.js';
import { stageIndexedWorkouts } from './workoutHistoryPersistence.js';
import {
  getWorkoutPhoto,
  listWorkoutPhotoMetadata,
  stageWorkoutPhotoRestore,
} from "./workoutPhotos.js";
import {
  beginRestoreTransaction,
  finishRestoreTransaction,
  recoverInterruptedRestore,
} from "./restoreTransaction.js";

export const BACKUP_TYPE = "rook-backup";
export const BACKUP_SCHEMA_VERSION = 2;
export const DATA_FORMAT_VERSION = 3;
export const APP_VERSION =
  typeof __ROOK_APP_VERSION__ !== "undefined" ? __ROOK_APP_VERSION__ : "1.0.0";

export class BackupError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "BackupError";
    this.code = code;
    Object.assign(this, details);
  }
}

function fail(code, message) {
  throw new BackupError(code, message);
}

function asObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("invalid-backup", `${label} is missing or invalid.`);
  return value;
}

async function sha256(bytes) {
  if (!globalThis.crypto?.subtle)
    fail("unsupported-browser", "This browser cannot verify backup integrity.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function blobBytes(blob) {
  if (typeof blob?.arrayBuffer === "function")
    return new Uint8Array(await blob.arrayBuffer());
  if (typeof FileReader !== "undefined")
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(reader.error || new Error("Photo read failed."));
      reader.readAsArrayBuffer(blob);
    });
  fail("photo-read-failed", "A workout photo could not be read. No backup was created.");
}

function extensionFor(mimeType) {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/heic") return "heic";
  return "jpg";
}

function hasImageSignature(bytes, mimeType) {
  if (mimeType === "image/jpeg")
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/png")
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mimeType === "image/webp")
    return strFromU8(bytes.subarray(0, 4)) === "RIFF" && strFromU8(bytes.subarray(8, 12)) === "WEBP";
  if (mimeType === "image/heic")
    return strFromU8(bytes.subarray(4, 8)) === "ftyp";
  return false;
}

function validateDurableState(raw) {
  const state = asObject(raw, "ROOK data");
  if (![2, 3].includes(state.schemaVersion)) {
    if (Number(state.schemaVersion) > DATA_FORMAT_VERSION)
      fail("newer-data-version", "This backup was created by a newer version of ROOK. Update ROOK before restoring it.");
    fail("unsupported-data-version", "This backup uses an unsupported ROOK data format.");
  }
  if (state.schemaVersion === 3) {
    for (const key of [
      "profile", "program", "activeWorkout", "activeOptionalSession",
      "todayAdaptation", "weekScheduleOverrides", "workoutOccurrenceOverrides",
      "optionalSessions", "workouts", "workoutCorrections",
      "programChangeHistory", "conversations", "activeCoachConversationId",
      "progressFocusOverrideByPlanId", "weightTrackingEnabled", "weightCheckins", "ai",
    ])
      if (!Object.hasOwn(state, key))
        fail("invalid-backup", `Required ROOK data is missing: ${key}.`);
  }
  asObject(state.profile, "Training profile");
  if (state.program !== null) asObject(state.program, "Training plan");
  for (const key of ["workouts", "optionalSessions", "workoutCorrections", "programChangeHistory", "conversations", "weightCheckins", "importedMeasurementSources"])
    if (state[key] !== undefined && !Array.isArray(state[key]))
      fail("invalid-backup", `${key} is invalid.`);
  if (state.planVersions !== undefined && !Array.isArray(state.planVersions))
    fail("invalid-backup", "planVersions is invalid.");
  if (state.flexibleWeek != null) {
    const flexible = asObject(state.flexibleWeek, "Flexible Week");
    if (flexible.schemaVersion !== 1) fail("invalid-backup", "Unsupported Flexible Week version.");
    const sessions = asObject(flexible.sessions, "Flexible Week sessions");
    const dates = new Set();
    const validCalendarDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
    for (const [id, record] of Object.entries(sessions)) {
      if (!record || record.id !== id || id !== `${record.workoutId}:${record.originalDate}` || typeof record.workoutId !== 'string' || !validCalendarDate(record.originalDate) || !validCalendarDate(record.scheduledDate) || typeof record.planFingerprint !== 'string' || typeof record.skipped !== 'boolean') fail("invalid-backup", "Invalid Flexible Week session.");
      const pending=!record.skipped && flexibleSessionStatus(state,record)!=='completed';
      if (pending && dates.has(record.scheduledDate)) fail("invalid-backup", "Conflicting Flexible Week dates.");
      if (pending) dates.add(record.scheduledDate);
    }
  }
  if (state.completedTrainingBlocks !== undefined && !Array.isArray(state.completedTrainingBlocks))
    fail("invalid-backup", "completedTrainingBlocks is invalid.");
  for (const block of [state.program?.trainingBlock, ...(state.completedTrainingBlocks || [])].filter(Boolean)) {
    if(block.deloadChoices!==undefined){
      const choices=asObject(block.deloadChoices,'Deload week choices');
      for(const [number,choice] of Object.entries(choices)){
        if(!/^(?:[1-9]|1[0-2])$/.test(number)||!choice||typeof choice.id!=='string'||choice.weekNumber!==Number(number)||
          !['deload','normal','rest'].includes(choice.mode)||typeof choice.selectedAt!=='string'||!Number.isFinite(Date.parse(choice.selectedAt)))
          fail('invalid-backup','Invalid deload week choice.');
        if(choice.mode==='rest'&&(!/^\d{4}-\d{2}-\d{2}$/.test(choice.restFrom||'')||!/^\d{4}-\d{2}-\d{2}$/.test(choice.restThrough||'')||
          !Number.isFinite(Date.parse(`${choice.restFrom}T12:00:00`))||Math.round((Date.parse(`${choice.restThrough}T12:00:00Z`)-Date.parse(`${choice.restFrom}T12:00:00Z`))/86400000)!==6))
          fail('invalid-backup','Invalid planned rest week.');
      }
    }
    if (block.resolvedSkips !== undefined && (!Array.isArray(block.resolvedSkips) || block.resolvedSkips.some(item =>
      !item || typeof item.blockWorkoutId !== 'string' || typeof item.blockWeekId !== 'string' ||
      !block.weeks?.some(week => week.id === item.blockWeekId && week.workouts?.some(ref => ref.id === item.blockWorkoutId)))))
      fail("invalid-backup", "Invalid resolved block-session references.");
    if (block.program !== undefined && (!block.program || !Array.isArray(block.program.days) || block.program.days.some(day => !day || !Array.isArray(day.exercises))))
      fail("invalid-backup", "Invalid archived block program.");
    if (block.reviewSummary !== undefined) {
      const review = asObject(block.reviewSummary, "Block review");
      if (review.blockId !== block.id || typeof review.name !== 'string' || typeof review.startDate !== 'string' ||
          !Array.isArray(review.rows) || review.rows.some(row => !row || typeof row.id !== 'string' || typeof row.name !== 'string' ||
            typeof row.reason !== 'string' || !['progressed', 'held', 'review', 'insufficient'].includes(row.status)))
        fail("invalid-backup", "Invalid archived block review.");
      for (const key of ['totalWeeks', 'plannedSessions', 'completedSessions', 'endedEarly', 'skipped', 'optionalCompleted', 'moved', 'adjusted', 'loggedSets', 'prescribedSets', 'progressed', 'held', 'review', 'prs'])
        if (!Number.isSafeInteger(review[key]) || review[key] < 0) fail("invalid-backup", "Invalid block review counts.");
    }
  }
  if (state.customExercises !== undefined && !Array.isArray(state.customExercises))
    fail("invalid-backup", "customExercises is invalid.");
  if (state.exerciseAliases !== undefined && !Array.isArray(state.exerciseAliases))
    fail("invalid-backup", "exerciseAliases is invalid.");
  const hydrated = deserializeState(state, { strict: true });
  for (const workout of state.workouts || []) {
    if (!validSessionFeedback(workout.sessionFeedback)) fail('invalid-backup', 'Invalid session feedback.');
    if (workout.correctedAt !== undefined && (typeof workout.correctedAt !== 'string' || !Number.isFinite(Date.parse(workout.correctedAt)))) fail('invalid-backup', 'Invalid workout correction timestamp.');
    if (workout.correctionRevision !== undefined && (!Number.isSafeInteger(workout.correctionRevision) || workout.correctionRevision < 1)) fail('invalid-backup', 'Invalid workout correction revision.');
    for (const exercise of workout.exercises || []) if (exercise.originalPrescription !== undefined && (!exercise.originalPrescription || !Array.isArray(exercise.originalPrescription.sets))) fail('invalid-backup', 'Invalid original workout prescription.');
  }
  if (state.program && !hydrated.program)
    fail("invalid-backup", "The training plan in this backup is invalid.");
  return hydrated;
}

export function migrateBackupManifest(manifest) {
  const value = asObject(manifest, "Backup metadata");
  if (value.type !== BACKUP_TYPE)
    fail("wrong-file-type", "Choose a ROOK backup ZIP file.");
  const version = Number(value.schemaVersion);
  if (version > BACKUP_SCHEMA_VERSION)
    fail("newer-backup-version", "This backup was created by a newer version of ROOK. Update ROOK before restoring it.");
  if (version < 1 || !Number.isInteger(version))
    fail("unsupported-backup-version", "This ROOK backup version is not supported.");
  if (!value.createdAt || Number.isNaN(new Date(value.createdAt).getTime()))
    fail("invalid-backup", "The backup creation date is missing or invalid.");
  if (!Number.isInteger(Number(value.dataFormatVersion)))
    fail("invalid-backup", "The ROOK data format version is missing.");
  asObject(value.counts, "Backup validation counts");
  if (!Array.isArray(value.photos) || value.photosIncluded !== true)
    fail("invalid-backup", "Workout photo metadata is missing or invalid.");
  const omittedPhotos = value.omittedPhotos ?? [];
  if (!Array.isArray(omittedPhotos))
    fail("invalid-backup", "Unavailable workout photo metadata is invalid.");
  for (const photo of omittedPhotos) {
    asObject(photo, "Unavailable workout photo metadata");
    if (!photo.id || !photo.reason || (photo.workoutId !== null && !photo.workoutId))
      fail("invalid-backup", "Unavailable workout photo metadata is invalid.");
  }
  // Keep the source version: archive counters are validated before migration.
  return {
    ...value,
    schemaVersion: version,
    photosComplete: value.photosComplete ?? omittedPhotos.length === 0,
    omittedPhotos,
  };
}

function photoReferences(state) {
  const references = new Map();
  for (const workout of state.workouts || []) {
    if (!workout?.photoId) continue;
    if (!workout.id || references.has(workout.photoId))
      fail("invalid-backup", "Workout photo references are invalid.");
    references.set(workout.photoId, workout.id);
  }
  return references;
}

export function durableBackupState(state) {
  const durable = structuredClone(state);
  delete durable.selectedDay;
  delete durable.selectedDate;
  delete durable.coachDraft;
  delete durable.dataSafety;
  durable.ai = {
    ...(durable.ai?.lastPlanSource ? { lastPlanSource: durable.ai.lastPlanSource } : {}),
    ...(durable.ai?.planUpgradeDismissed !== undefined
      ? { planUpgradeDismissed: Boolean(durable.ai.planUpgradeDismissed) }
      : {}),
  };
  return durable;
}

async function unavailableLocalPhotos(state, photoRecords, photoLoader) {
  const references = photoReferences(state);
  const records = Array.isArray(photoRecords) ? photoRecords : [];
  const byId = new Map(records.map((record) => [record?.id, record]));
  const unavailable = [];
  for (const [id, workoutId] of references) {
    const metadata = byId.get(id);
    const record = metadata?.blob ? metadata : await photoLoader?.(id);
    if (!record?.blob || record.workoutId !== workoutId) {
      unavailable.push({ id, workoutId, reason: "missing" });
      continue;
    }
    const mimeType = String(record.mimeType || record.blob.type || "");
    try {
      const bytes = await blobBytes(record.blob);
      if (!mimeType.startsWith("image/") || !hasImageSignature(bytes, mimeType))
        unavailable.push({ id, workoutId, reason: "unreadable" });
    } catch {
      unavailable.push({ id, workoutId, reason: "unreadable" });
    }
  }
  const seenOrphans = new Set();
  for (const record of records) {
    if (!record?.id || references.has(record.id) || seenOrphans.has(record.id)) continue;
    seenOrphans.add(record.id);
    unavailable.push({ id: record.id, workoutId: record.workoutId || null, reason: "orphaned" });
  }
  return unavailable;
}

export async function buildBackupArchive(
  state,
  photoRecords,
  {
    createdAt = new Date().toISOString(),
    allowUnavailablePhotos = false,
    photoLoader,
    returnParts = false,
  } = {},
) {
  let durableState = durableBackupState(
    validateDurableState(JSON.parse(serializeState(durableBackupState(state)))),
  );
  const unavailable = await unavailableLocalPhotos(durableState, photoRecords, photoLoader);
  if (unavailable.length && !allowUnavailablePhotos) {
    const count = unavailable.length;
    throw new BackupError(
      "unavailable-photos",
      `${count} workout ${count === 1 ? "photo is" : "photos are"} unavailable. Your ROOK data is unchanged.`,
      { unavailablePhotos: unavailable },
    );
  }
  if (unavailable.length) {
    const unavailableReferences = new Set(
      unavailable.filter((photo) => photo.reason !== "orphaned").map((photo) => photo.id),
    );
    durableState = structuredClone(durableState);
    durableState.workouts = durableState.workouts.map((workout) =>
      unavailableReferences.has(workout.photoId)
        ? { ...workout, photoId: null }
        : workout,
    );
  }
  const references = photoReferences(durableState);
  const serializedState = serializeState(durableState);
  const stateBytes = strToU8(serializedState);
  if (stateBytes.byteLength > BACKUP_ARCHIVE_LIMITS.entry || references.size + 2 > BACKUP_ARCHIVE_LIMITS.entries)
    fail('archive-limit', 'This backup exceeds the safe restore size or photo-count limit. No backup was created.');
  let expandedSize = stateBytes.byteLength;
  const byId = new Map((photoRecords || []).map((record) => [record?.id, record]));
  const chunks = [];
  let finishZip;
  let failZip;
  const completedZip = new Promise((resolve, reject) => {
    finishZip = resolve;
    failZip = reject;
  });
  const zip = new Zip((error, chunk, final) => {
    if (error) {
      failZip(error);
      return;
    }
    chunks.push(chunk);
    if (final && returnParts) {
      finishZip({ parts: chunks, bytes: null });
    } else if (final) {
      const size = chunks.reduce((total, item) => total + item.byteLength, 0);
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const item of chunks) {
        bytes.set(item, offset);
        offset += item.byteLength;
      }
      finishZip({ parts: null, bytes });
    }
  });
  const photos = [];
  let index = 0;
  for (const [id, workoutId] of references) {
    const metadata = byId.get(id);
    const record = metadata?.blob ? metadata : await photoLoader?.(id);
    if (!record?.blob || record.workoutId !== workoutId)
      fail("photo-read-failed", "A workout photo could not be read. No backup was created.");
    const mimeType = String(record.mimeType || record.blob.type || "");
    if (!mimeType.startsWith("image/"))
      fail("photo-read-failed", "A workout photo has an invalid format. No backup was created.");
    const bytes = await blobBytes(record.blob);
    expandedSize += bytes.byteLength;
    if (bytes.byteLength > BACKUP_ARCHIVE_LIMITS.entry || expandedSize > BACKUP_ARCHIVE_LIMITS.expanded)
      fail('archive-limit', 'This backup exceeds the safe restore size limit. No backup was created.');
    if (!hasImageSignature(bytes, mimeType))
      fail("photo-read-failed", "A workout photo is unreadable. No backup was created.");
    const path = `photos/${String(++index).padStart(6, "0")}.${extensionFor(mimeType)}`;
    const photoEntry = new ZipPassThrough(path);
    zip.add(photoEntry);
    photoEntry.push(bytes, true);
    photos.push({
      id,
      workoutId,
      path,
      mimeType,
      size: bytes.byteLength,
      sha256: await sha256(bytes),
      width: Number(record.width) || null,
      height: Number(record.height) || null,
      createdAt: record.createdAt || null,
    });
  }
  const counts = canonicalBackupCounts(JSON.parse(serializedState), photos);
  const manifest = {
    type: BACKUP_TYPE,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    createdAt,
    dataFormatVersion: DATA_FORMAT_VERSION,
    photosIncluded: true,
    photosComplete: unavailable.length === 0,
    omittedPhotos: unavailable,
    counts,
    photos,
  };
  const manifestEntry = new ZipDeflate("manifest.json", { level: 6 });
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  if (manifestBytes.byteLength > BACKUP_ARCHIVE_LIMITS.entry || expandedSize + manifestBytes.byteLength > BACKUP_ARCHIVE_LIMITS.expanded)
    fail('archive-limit', 'This backup exceeds the safe restore size limit. No backup was created.');
  zip.add(manifestEntry);
  manifestEntry.push(manifestBytes, true);
  const stateEntry = new ZipDeflate("data/state.json", { level: 6 });
  zip.add(stateEntry);
  stateEntry.push(stateBytes, true);
  zip.end();
  const output = await completedZip;
  const archiveSize = output.bytes?.byteLength ?? output.parts.reduce((size, part) => size + part.byteLength, 0);
  if (archiveSize > BACKUP_ARCHIVE_LIMITS.compressed)
    fail('archive-limit', 'This backup exceeds the safe 100 MB restore limit. No backup was created.');
  return {
    ...output,
    manifest,
    filename: `ROOK-backup-${createdAt.slice(0, 10)}.zip`,
  };
}

function parseJsonEntry(entries, path, label) {
  const bytes = entries[path];
  if (!bytes) fail("invalid-backup", `${label} is missing.`);
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    fail("corrupted-backup", `${label} is corrupted.`);
  }
}

export async function parseBackupArchive(source) {
  let entries;
  try {
    entries = await readBoundedArchive(source);
  } catch (error) {
    if (error instanceof ArchiveError) fail(error.code, error.message);
    fail("wrong-file-type", "This file is not a valid ROOK backup ZIP.");
  }
  const manifest = migrateBackupManifest(parseJsonEntry(entries, "manifest.json", "Backup metadata"));
  if (
    typeof manifest.photosComplete !== "boolean" ||
    (manifest.photosComplete && manifest.omittedPhotos.length) ||
    (!manifest.photosComplete && !manifest.omittedPhotos.length)
  )
    fail("invalid-backup", "Workout photo completeness metadata is invalid.");
  if (Number(manifest.dataFormatVersion) > DATA_FORMAT_VERSION)
    fail("newer-data-version", "This backup was created by a newer version of ROOK. Update ROOK before restoring it.");
  const rawState = parseJsonEntry(entries, "data/state.json", "ROOK data");
  if (Number(rawState?.schemaVersion) !== Number(manifest.dataFormatVersion))
    fail("corrupted-backup", "Backup metadata does not match its ROOK data.");
  const state = validateDurableState(rawState);
  const allowedPaths = new Set(["manifest.json", "data/state.json"]);
  const references = photoReferences(state);
  const seenIds = new Set();
  const omittedIds = new Set();
  for (const photo of manifest.omittedPhotos) {
    if (omittedIds.has(photo.id))
      fail("invalid-backup", "Unavailable workout photo metadata is invalid.");
    omittedIds.add(photo.id);
  }
  const photos = [];
  for (const photo of Array.isArray(manifest.photos) ? manifest.photos : []) {
    asObject(photo, "Workout photo metadata");
    if (
      !photo.id ||
      !/^photos\/[a-zA-Z0-9._-]+$/.test(photo.path) ||
      seenIds.has(photo.id) ||
      omittedIds.has(photo.id)
    )
      fail("invalid-backup", "Workout photo metadata is invalid.");
    if (references.get(photo.id) !== photo.workoutId)
      fail("invalid-backup", "A workout photo is linked to the wrong workout.");
    const bytes = entries[photo.path];
    if (!bytes || bytes.byteLength !== Number(photo.size))
      fail("corrupted-photo", "A workout photo is missing or corrupted. Current ROOK data was not changed.");
    if (!String(photo.mimeType || "").startsWith("image/"))
      fail("corrupted-photo", "A workout photo has an invalid format. Current ROOK data was not changed.");
    if (!hasImageSignature(bytes, photo.mimeType))
      fail("corrupted-photo", "A workout photo is unreadable. Current ROOK data was not changed.");
    if ((await sha256(bytes)) !== photo.sha256)
      fail("corrupted-photo", "A workout photo failed its integrity check. Current ROOK data was not changed.");
    allowedPaths.add(photo.path);
    seenIds.add(photo.id);
    photos.push({
      id: photo.id,
      workoutId: photo.workoutId,
      blob: new Blob([bytes], { type: photo.mimeType }),
      mimeType: photo.mimeType,
      width: Number(photo.width) || null,
      height: Number(photo.height) || null,
      createdAt: photo.createdAt || manifest.createdAt,
    });
  }
  if (seenIds.size !== references.size)
    fail("corrupted-photo", "One or more workout photos are missing. Current ROOK data was not changed.");
  for (const path of Object.keys(entries))
    if (!allowedPaths.has(path) && !path.endsWith("/"))
      fail("invalid-backup", "This backup contains unexpected data.");
  const countValidation = compareBackupCounts(manifest.counts, rawState, photos,{schemaVersion:manifest.schemaVersion});
  const mismatchedFields = countValidation.filter(row => !['match', 'legacy-zero'].includes(row.status)).map(row => row.field);
  if (mismatchedFields.length)
    throw new BackupError("corrupted-backup", `Backup validation counts do not match its contents (${mismatchedFields.join(', ')}).`,
      { countValidation, mismatchedFields });
  return { manifest, state, photos, countValidation };
}

export async function createBackup(state, options) {
  const photoMetadata = await listWorkoutPhotoMetadata();
  return buildBackupArchive(state, photoMetadata, {
    ...options,
    photoLoader: getWorkoutPhoto,
    returnParts: true,
  });
}

export function commitPreparedRestore(prepared, options = {}) {
  return withStorageTransaction(() => commitPreparedRestoreLocked(prepared, options));
}
async function commitPreparedRestoreLocked(prepared, {
  currentState,
  storage = globalThis.localStorage,
  beginRestore = beginRestoreTransaction,
  stagePhotos = stageWorkoutPhotoRestore,
  recoverRestore = recoverInterruptedRestore,
  finishRestore = finishRestoreTransaction,
  reason = 'backup-restore:user-confirmed',
} = {}) {
  // Validate again at the transaction boundary, including non-file callers.
  validateDurableState(prepared.state);
  await stageIndexedWorkouts(storage, prepared.state.workouts ?? []);
  const journal = beginRestore(currentState, storage);
  const restoredState = serializeState(prepared.state);
  try {
    await stagePhotos(prepared.photos, journal.id);
    if (!saveSerializedState(restoredState, { storage, reason, replacement: true })) throw new Error('Restore could not be saved.');
    await finishRestore({ storage });
  } catch (error) {
    try {
      await recoverRestore({ storage, lockHeld: true });
    } catch {
      fail("rollback-failed", "Restore failed and ROOK could not verify the rollback. Keep this app open and try again.");
    }
    throw error instanceof BackupError
      ? error
      : new BackupError("restore-write-failed", "Restore failed. Your current ROOK data is unchanged.", {causeName:error?.name || 'Error'});
  }
  return prepared.state;
}

export async function requestPersistentStorage() {
  return (await inspectStorageProtection({ request: true })).result;
}

export function backupUserMessage(error, action = "restore") {
  if (error instanceof BackupError) return error.message;
  if (error?.name === "QuotaExceededError")
    return action === "backup"
      ? "There isn’t enough device storage to create this backup. Free some space and try again."
      : "There isn’t enough device storage to restore this backup. Free some space and try again.";
  return action === "backup"
    ? "Backup creation failed. Your ROOK data is unchanged."
    : "Restore failed. Your current ROOK data is unchanged.";
}

export function backupFile(archive) {
  return new File(archive.parts || [archive.bytes], archive.filename, {
    type: "application/zip",
  });
}

export function downloadBackupFile(file) {
  if (!globalThis.URL?.createObjectURL || !globalThis.document)
    fail("unsupported-browser", "This browser cannot save backup files.");
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function presentBackupFile(file) {
  const nativeResult = await presentNativeFile(file, { title: 'ROOK backup' });
  if (nativeResult) return nativeResult;
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "ROOK backup" });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // A browser can report file sharing support and still fail at runtime.
    }
  }
  downloadBackupFile(file);
  return "downloaded";
}
