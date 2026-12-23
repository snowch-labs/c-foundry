// Copyright © 2026 Christopher Snow.
export const idleChoices=[5,15,30,60];
export const defaultIdleMinutes=30;
// Preference keys are per app. cuda-python-lab: appId 'cuda-python-lab', introVersion 3.
export function preferenceKeys({appId,introVersion=1,idle,intro}={}) {
  if(!idle||!intro){
    if(typeof appId!=='string'||!/^[a-z0-9][a-z0-9-]*$/.test(appId))throw new Error('Configure an appId (lowercase letters, digits and hyphens).');
  }
  return {idle:idle??`${appId}:code-runner-idle-minutes`,intro:intro??`${appId}:code-runner-intro:${introVersion}`};
}
export function idleMinutes(value) {
  const minutes=Number(value);
  return idleChoices.includes(minutes)?minutes:defaultIdleMinutes;
}
export const wasmSize=bytes=>bytes==null?'Unavailable':`${(bytes/1048576).toFixed(1)} MiB`;
export const elapsedTime=ms=>ms==null?'No successful run yet':`${(ms/1000).toFixed(1)} s`;
