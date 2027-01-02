import {it,expect,vi} from 'vitest';
import {AIService} from './aiService.js';
import {aiAuthorizationHeaders} from './aiAuthorization.js';
import {aiFetch} from './aiTransport.js';
import {createReturningUserFixture} from './demoFixture.js';
import {applyCoachRequestResult} from './coachRequestResult.js';
vi.mock('./aiAuthorization.js',()=>({aiAuthorizationHeaders:vi.fn()}));
vi.mock('./aiTransport.js',()=>({aiFetch:vi.fn()}));

it.each(['ai-declined','email-verification-required','sign-in-required'])('stops plan generation after a single %s response',async code=>{
  const status=vi.spyOn(AIService,'status').mockResolvedValue({available:true});
  aiAuthorizationHeaders.mockReset().mockRejectedValue(Object.assign(new Error('Stopped'),{code}));
  try{
    await expect(AIService.generateTrainingPlan(createReturningUserFixture(2).profile)).rejects.toMatchObject({code});
    expect(aiAuthorizationHeaders).toHaveBeenCalledTimes(1);
    expect(aiFetch).not.toHaveBeenCalled();
  }finally{status.mockRestore();}
});

it('keeps declined messages local and distinct from a network failure',()=>{
  const state=createReturningUserFixture(2);
  const identity={profileId:state.profile.id,entryId:'e',conversationId:'c',requestId:'q'};
  state.conversations=[{id:'e',conversationId:'c',coachRequestId:'q',user:'Test'}];
  const next=applyCoachRequestResult(state,identity,{requestError:'local-only'});
  expect(next.conversations[0]).toMatchObject({requestError:'local-only',user:'Test'});
  expect(next.conversations[0]).not.toHaveProperty('coachRequestId');
  expect(state.conversations[0]).not.toHaveProperty('requestError');
});
