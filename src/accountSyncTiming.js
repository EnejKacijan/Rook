// A live WebKit Firestore server read took 29.7 seconds in isolated QA.
// Allow one bounded cloud read without relaxing account/profile validation.
export const ACCOUNT_CLOUD_READ_TIMEOUT_MS = 45000;

// An expired read has no write side effects. The next pass must obtain a
// fresh server snapshot before it can apply changes on either side.
export function readAccountCloudWithDeadline(read) {
  let timer;
  const timeout = new Promise((_, reject) => {
    const error = Object.assign(new Error('Cloud backup read timed out.'), { code: 'cloud-read-timeout' });
    timer = setTimeout(() => reject(error), ACCOUNT_CLOUD_READ_TIMEOUT_MS);
  });
  return Promise.race([Promise.resolve().then(read), timeout]).finally(() => clearTimeout(timer));
}
