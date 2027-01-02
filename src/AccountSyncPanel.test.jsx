import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountSyncLock, AccountSyncPanel, accountSyncStatus } from './AccountSyncPanel.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
const Modal = ({ children, close }) => <div>{children(close)}</div>;
function render(element) {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  act(() => root.render(element));
}
const button = label => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === label);
const click = async element => { await act(async () => element.click()); };
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); root = null; host = null; });

it.each([true,false])('only shows a workout comparison on the unlocked profile (locked=%s)',locked=>{
  const comparison={device:{count:2,last:'2026-10-10'},cloud:{count:1,last:'2026-10-08'}};
  render(<AccountSyncPanel Modal={Modal} sync={{state:'needs-attention',comparison,linked:true,locked}}/>);
  expect(host.textContent.includes('2 workouts · Last 2026-10-10')).toBe(!locked);
  expect(host.textContent.includes('1 workout · Last 2026-10-08')).toBe(!locked);
});
it('does not offer an unconfigured provider',()=>{
  render(<AccountSyncPanel Modal={Modal} sync={{state:'synced',pendingCount:0,providers:[],linked:false}}/>);
  expect(host.textContent).not.toContain('Create account with Google');
});
describe('account status copy', () => {
  it('keeps identity and status concise, with backup and photo details available from the info button', async () => {
    render(<AccountSyncPanel Modal={Modal} sync={{ state: 'synced', pendingCount: 0, linked: true, email: 'long.account@example.com', lastSuccessAt: '2026-10-11T12:00:00Z' }}/>);
    const summary = document.querySelector('.account-sync-summary');
    expect(summary.querySelector('.account-sync-identity').textContent).toBe('long.account@example.com');
    expect(summary.querySelector('[role="status"]').textContent).toBe('Synced');
    expect(summary.textContent).not.toContain('Last successful sync');
    expect(summary.textContent).not.toContain('Workout photos stay');
    const info=document.querySelector('[aria-label="Sync information"]');
    expect(info.getAttribute('aria-haspopup')).toBe('dialog');expect(info.getAttribute('aria-expanded')).toBe('false');
    await click(info);
    const dialog=document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('Last successful sync');
    expect(dialog.textContent).toContain('Your ROOK training data is backed up');
    expect(dialog.textContent).toContain('Workout photos stay on this device; cloud sync does not include them.');
    expect(info.getAttribute('aria-expanded')).toBe('true');
    await click(document.querySelector('[aria-label="Close sync information"]'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const signOut = document.querySelector('.account-sync-sign-out');
    expect(signOut.parentElement).toBe(summary.parentElement);
    expect(signOut.querySelector('.rook-navigation-chevron')).toBeNull();
    expect(signOut.textContent).toContain('Your local data stays on this device');
  });
  it('only says Synced when the acknowledged queue is empty', () => {
    expect(accountSyncStatus({ state: 'synced', pendingCount: 0 })).toBe('Synced');
    expect(accountSyncStatus({ state: 'synced', pendingCount: 2 })).toBe('Syncing…');
    expect(accountSyncStatus({ state: 'offline', pendingCount: 2 })).toBe('Offline · saved on this device');
    expect(accountSyncStatus({ state: 'offline', linked: true, pendingCount: 2 })).toBe('Sync needs attention · offline');
    expect(accountSyncStatus({ state: 'not-configured' })).toBe('Cloud backup is not configured');
    expect(accountSyncStatus({ state: 'not-configured', category: 'rollout-off' })).toBe('Cloud backup is not available yet');
    expect(accountSyncStatus({ state: 'auth-unavailable' })).toBe('Account connection needs attention');
  });
  it('keeps the anonymous recovery limitation visible while moving photo details into info', async () => {
    render(<AccountSyncPanel Modal={Modal} sync={{ state: 'synced', pendingCount: 0, linked: false, canSecure: true, secureWithGoogle: vi.fn() }}/>);
    expect(document.body.textContent).toContain('Cloud copy for this device');
    expect(document.querySelector('.account-sync-summary').textContent).toContain('You cannot restore it by signing in');
    expect(document.body.textContent).not.toContain('Workout photos stay on this device');
    expect(document.body.textContent).toContain('Create account with Google');
    expect(document.body.textContent).toContain('Link this profile to Google');
    await click(document.querySelector('[aria-label="Sync information"]'));
    expect(document.body.textContent).toContain('Workout photos stay on this device');
    expect(document.querySelector('[role="dialog"]').textContent).not.toContain('Your ROOK training data is backed up');
  });
});

it('keeps a Google identity collision separate and offers a safe retry without switching profiles', async () => {
  const secureWithGoogle = vi.fn()
    .mockResolvedValueOnce({ status: 'existing-account-conflict' })
    .mockResolvedValueOnce({ status: 'linked' });
  render(<AccountSyncPanel Modal={Modal} sync={{ state: 'synced', pendingCount: 0, linked: false, canSecure: true, secureWithGoogle }}/>);
  await click(button('Create account with GoogleLink this profile to Google so you can restore it on another device. Your training data stays here.'));
  expect(document.body.textContent).toContain('will not merge the profiles automatically');
  expect(button('KEEP THIS PROFILE')).toBeTruthy();
  await click(button('TRY A DIFFERENT GOOGLE ACCOUNT'));
  expect(secureWithGoogle).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).not.toContain('will not merge the profiles automatically');
});

it('lets an established local profile connect Google while cloud backup is temporarily offline', async () => {
  const secureWithGoogle = vi.fn(async () => ({ status: 'linked' }));
  const snapshot = { state: 'offline', linked: false, canSecure: true, secureWithGoogle };
  render(<AccountSyncPanel Modal={Modal} sync={snapshot}/>);
  expect(document.body.textContent).toContain('Your training data stays here');
  await click(button('Create account with GoogleLink this profile to Google so you can restore it on another device. Your training data stays here.'));
  expect(secureWithGoogle).toHaveBeenCalledOnce();
  await act(async () => root.render(<AccountSyncPanel Modal={Modal} sync={{ ...snapshot, state: 'needs-attention', linked: true, canSecure: false, email: 'owner@example.com' }}/>));
  expect(document.body.textContent).toContain('Cloud backup still needs to finish');
  expect(document.body.textContent).toContain('Sync needs attention');
  await act(async () => root.render(<AccountSyncPanel Modal={Modal} sync={{ ...snapshot, state: 'synced', pendingCount: 0, linked: true, canSecure: false, email: 'owner@example.com' }}/>));
  expect(document.body.textContent).not.toContain('Create account with Google');
  await click(document.querySelector('[aria-label="Sync information"]'));
  expect(document.body.textContent).toContain('Google account connected. Your ROOK training data is backed up.');
});

it.each(['offline','needs-attention','auth-unavailable','not-configured','synced'])('keeps actionable %s limitations visible without opening info', state => {
  render(<AccountSyncPanel Modal={Modal} sync={{state,linked:true,pendingCount:2,category:'rollout-off'}}/>);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.querySelector('.account-sync-summary').textContent).toContain(state==='not-configured'?'Keep a ROOK backup file':'Cloud backup still needs to finish');
  if(state==='needs-attention')expect(document.body.textContent).toContain('Your saved data on this device is unchanged');
  expect(document.body.textContent).not.toContain('Your ROOK training data is backed up');
});

describe('account sign-out choices', () => {
  it('keeps the linked profile open when sign-out is cancelled', async () => {
    const signOutAccount = vi.fn(async () => {});
    render(<AccountSyncPanel Modal={Modal} sync={{ state: 'synced', linked: true, signOutAccount }}/>);
    await click(button('Sign outYour local data stays on this device'));
    expect(document.body.textContent).toContain('Your ROOK data will stay on this device');
    await click(button('CANCEL'));
    expect(signOutAccount).not.toHaveBeenCalled();
  });
  it('signs out only after explicit confirmation', async () => {
    const signOutAccount = vi.fn(async () => {});
    render(<AccountSyncPanel Modal={Modal} sync={{ state: 'synced', linked: true, signOutAccount }}/>);
    await click(button('Sign outYour local data stays on this device'));
    await click(button('SIGN OUT'));
    expect(signOutAccount).toHaveBeenCalledOnce();
  });
  it('requires confirmation before opening a separate unsigned profile', async () => {
    const useSeparateProfile = vi.fn(async () => {});
    render(<AccountSyncLock Modal={Modal} sync={{ signInToThisDevice: vi.fn(), useSeparateProfile }}/>);
    await click(button('Use another ROOK profile'));
    expect(button('SIGN IN WITH ANOTHER ACCOUNT')).toBeTruthy();
    expect(useSeparateProfile).not.toHaveBeenCalled();
    await click(button('START WITHOUT AN ACCOUNT'));
    expect(document.body.textContent).toContain('Your saved profile will stay protected on this device');
    expect(useSeparateProfile).not.toHaveBeenCalled();
    await click(button('GO BACK'));
    expect(useSeparateProfile).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('SIGN IN WITH ANOTHER ACCOUNT'));
    await click(button('START WITHOUT AN ACCOUNT'));
    expect(document.activeElement).toBe(button('GO BACK'));
    await click(button('CONTINUE'));
    expect(useSeparateProfile).toHaveBeenCalledOnce();
  });
  it('keeps owner recovery and another-account login separate; cancel does not act', async () => {
    const sync = { signInToThisDevice: vi.fn(async () => {}), signInWithAnotherAccount: vi.fn(async () => {}) };
    render(<AccountSyncLock Modal={Modal} sync={sync}/>);
    await click(button('CONTINUE WITH GOOGLE'));
    expect(sync.signInToThisDevice).toHaveBeenCalledOnce();
    await click(button('Use another ROOK profile'));
    await click(button('CANCEL'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(sync.signInWithAnotherAccount).not.toHaveBeenCalled();
    await click(button('Use another ROOK profile'));
    await click(button('SIGN IN WITH ANOTHER ACCOUNT'));
    expect(sync.signInWithAnotherAccount).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toMatch(/Delete local data|Delete account|Start over/i);
  });
  it('prevents duplicate submissions and presents a failure inside the choice, without onboarding', async () => {
    let reject;
    const signInWithAnotherAccount = vi.fn(() => new Promise((_, fail) => { reject = fail; }));
    render(<AccountSyncLock Modal={Modal} sync={{ signInWithAnotherAccount }}/>);
    await click(button('Use another ROOK profile'));
    const action = button('SIGN IN WITH ANOTHER ACCOUNT');
    await act(async () => { action.click(); action.click(); });
    expect(signInWithAnotherAccount).toHaveBeenCalledOnce();
    expect(button('START WITHOUT AN ACCOUNT').disabled).toBe(true);
    expect(document.querySelector('[role="dialog"]').dispatchEvent(new CustomEvent('rook:before-sheet-close', { cancelable: true }))).toBe(false);
    await act(async () => reject(new Error('Account check unavailable. Your data is protected.')));
    expect(document.querySelector('[role="dialog"] [role="alert"]').textContent).toContain('Account check unavailable');
    expect(button('START WITHOUT AN ACCOUNT').disabled).toBe(false);
    expect(document.querySelector('[role="dialog"]').dispatchEvent(new CustomEvent('rook:before-sheet-close', { cancelable: true }))).toBe(true);
    expect(document.body.textContent).toContain('This device has saved training data');
  });
});

it('shows a private sync issue code with working retry and local backup actions', async () => {
  const retrySync=vi.fn(), onBackup=vi.fn();
  render(<AccountSyncPanel Modal={Modal} onBackup={onBackup} sync={{
    state:'needs-attention', linked:true, category:'delete-intent-missing', retrySync,
    email:'owner@example.test', lastSuccessAt:'2026-10-11T12:00:00Z',
  }}/>);
  await click(button('Retry sync'));expect(retrySync).toHaveBeenCalledOnce();
  await click(button('Back up ROOK'));expect(onBackup).toHaveBeenCalledOnce();
  await click(document.querySelector('[aria-label="Sync information"]'));
  const details=document.querySelector('[role="dialog"]');
  expect(details.querySelector('code').textContent).toBe('delete-intent-missing');
  expect(details.textContent).toContain(new Date('2026-10-11T12:00:00Z').toLocaleString());
  expect(details.textContent).not.toContain('owner@example.test');
});

it('shows manual retry progress and keeps the outcome visible after the request finishes', async () => {
  const sync = { state:'needs-attention', linked:true, category:'permission-denied', retrySync:vi.fn() };
  const panel = syncState => <AccountSyncPanel Modal={Modal} sync={{...sync, ...syncState}}/>;
  const status = () => document.querySelector('.account-sync-status').textContent;
  render(panel({}));
  await click(button('Retry sync'));
  expect(sync.retrySync).toHaveBeenCalledOnce();
  act(() => root.render(panel({retryAttempt:{state:'syncing'}})));
  expect(button('Retrying…').disabled).toBe(true);
  expect(status()).toBe('Checking your cloud backup…');
  act(() => root.render(panel({retryAttempt:{state:'needs-attention',category:'permission-denied'}})));
  expect(button('Retry sync').disabled).toBe(false);
  expect(status()).toBe('Cloud storage refused access for this account.');
  act(() => root.render(panel({state:'synced',pendingCount:0,retryAttempt:{state:'synced'}})));
  expect(button('Retry sync')).toBeUndefined();
  expect(status()).toBe('Sync complete.');
});
