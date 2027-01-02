import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync,existsSync} from 'node:fs';
import {expect,it} from 'vitest';
import {ProgressionTipsPreference} from './ProgressionTipsPreference.jsx';
import {availableAccountProviders} from './accountProviders.js';
import {AccountProviderButtons} from './AccountProviderButtons.jsx';
import {nativeGoogleAuthApi} from './nativeGoogleAuth.js';
import {createReturningUserFixture} from './demoFixture.js';

it('publishes only free progression visibility, without unfinished Detailed entry points or purchase code',()=>{
  const state=createReturningUserFixture(0);state.profile.progressionGuidance='detailed';
  const html=renderToStaticMarkup(<ProgressionTipsPreference state={state} update={()=>{}}/>);
  expect(html).toContain('Basic');expect(html).toContain('Off');expect(html).not.toMatch(/Detailed|ROOK Pro|paywall/i);
  const app=readFileSync('src/App.jsx','utf8');
  expect(app).not.toMatch(/DetailedProgression|progressionReviewRequest|Set-by-set review|\bonUnlock\s*=/);
  for(const filename of ['DetailedProgressionAccess.jsx','DetailedProgressionPaywall.jsx','ProgressionReview.jsx','progressionReview.js'])
    expect(existsSync(`src/${filename}`)).toBe(false);
  expect(existsSync('ios/App/App.xcodeproj/project.pbxproj')).toBe(true);
  expect(JSON.parse(readFileSync('capacitor.config.json','utf8')).webDir).toBe('dist-ios');
});
it('retains verified web Google and email choices while omitting unfinished Apple and native entry points',()=>{
  expect(availableAccountProviders({platform:{isNative:false},env:{VITE_ROOK_EMAIL_PASSWORD_ROLLOUT:'true'}})).toEqual(['google.com','password']);
  const providers=availableAccountProviders({platform:{isNative:false},env:{VITE_ROOK_EMAIL_PASSWORD_ROLLOUT:'true',VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT:'true',VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'true'}});
  const html=renderToStaticMarkup(<AccountProviderButtons providers={providers}/>);
  expect(html).toContain('CONTINUE WITH GOOGLE');
  expect(html).toContain('CONTINUE WITH EMAIL');
  expect(html).not.toContain('Continue with Apple');
  expect(availableAccountProviders({platform:{isNative:true,isIOSNative:true},env:{}})).toEqual([]);
  expect(readFileSync('netlify.toml','utf8')).toContain('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT = "true"');
  const webAuth={signInWithPopup:()=>{}};
  expect(nativeGoogleAuthApi(webAuth,{})).toBe(webAuth);
});
