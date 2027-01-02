import {useState} from 'react';
import {AnimatedDetails} from './AnimatedDetails.jsx';
import { revokeAIConsent } from './aiPrivacy.js';
import { askDecision } from './decisionSheet.js';
import './releasePolish.css';

const policy=[
  [
    "Your training data",
    "ROOK keeps your profile, workouts, measurements and settings on this device. Local logging works without online AI. Removing the app or clearing its storage can remove the local copy. Keep a backup before changing phones."
  ],
  [
    "Accounts and sync",
    "When sync is enabled, Firebase can create a guest account and store an account identifier, your profile including an optional name, program, logged exercises, workout notes, measurements, training restrictions and schedule. If you connect a sign-in method, its provider handles authentication. Account sync does not transfer your private workout photos, Coach chat history or Coach memory."
  ],
  [
    "Online AI",
    "When you allow a supported AI feature, ROOK sends relevant information through its server to OpenAI. Depending on the feature, this includes your request, recent chat, workout or plan details, preferences, training restrictions, pasted plan text or photos you select for analysis. Avoid private information in free text. Photo review is optional and available to adult profiles. Workout photos are not sent automatically. ROOK requests that responses are not stored for retrieval. The provider may retain records under its own data policies."
  ],
  [
    "Control and deletion",
    "Reset AI permissions in Profile → Help before your next request. You can continue logging without sending anything to OpenAI. Use Account & sync → Delete account to remove the account and synced training profile. Delete local data under Data & backup clears local ROOK profiles on this device. Separately saved files, copies on other devices and already shared items are not removed."
  ],
  [
    "Retention",
    "Local records are kept until you remove them or clear storage. Synced training records are kept until removed or the account is deleted. Limited records can be kept for abuse prevention, usage limits and to prevent deleted accounts from syncing again. Your backup can include private photos, conversations and preferences. Only share it with people you trust."
  ]
];
const contact=import.meta.env.VITE_ROOK_SUPPORT_EMAIL;
export function PrivacySettings(){
  const [notice,setNotice]=useState('');
  async function reset(){
    if(!await askDecision({title:'Reset AI permissions?',body:'ROOK will ask again before sharing data with OpenAI. This applies to every profile on this device. Your training and chats stay here.',confirm:'Reset permissions'}))return;
    try{revokeAIConsent();setNotice('Permissions reset. New requests will ask first.');}
    catch{setNotice('Could not reset permissions. Check device storage.');}
  }
  return <section className="profile-help privacy-settings" aria-label="Privacy and support">
    <p className="eyebrow">PRIVACY &amp; SUPPORT</p>
    <AnimatedDetails className="profile-help-item"><summary>Privacy policy</summary>
      {policy.map(([title,text])=><div key={title}><strong>{title}</strong><p>{text}</p></div>)}
      <a href="https://openai.com/policies/privacy-policy/" target="_blank" rel="noopener noreferrer">OpenAI privacy policy</a>
    </AnimatedDetails>
    <AnimatedDetails className="profile-help-item"><summary>Online AI permissions</summary>
      <p>Coach chat, planning, training restrictions and imports each ask separately. Photo review asks every time. Reset permissions to stop automatic sharing for future requests.</p>
      <button className="text-button" type="button" onClick={reset}>Reset permissions</button>
      {notice&&<p role="status">{notice}</p>}
    </AnimatedDetails>
    <AnimatedDetails className="profile-help-item"><summary>Contact support</summary>
      <p>{contact?'Include your device, version and the steps that led to the problem.':'Bug reports on GitHub are public. Use example data only.'} Never post personal information, health details, photos, backups or passwords.</p>
      <a href={contact?'mailto:'+contact:'https://github.com/EnejKacijan/Rook/issues'} rel="noopener noreferrer" target="_blank">{contact?'Email ROOK support':'Open public issue tracker'}</a>
    </AnimatedDetails>
    <p className="sheet-footnote">ROOK {__ROOK_APP_VERSION__} · {__ROOK_BUILD_ID__}</p>
  </section>;
}
