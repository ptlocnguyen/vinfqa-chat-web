export const BACKEND_STATES=Object.freeze(['Sleeping','Starting','Ready','Unavailable','NOT_VERIFIED']);
export function nextStartupPollMs(status,attempts){
  return status==='Starting'&&Number.isInteger(attempts)&&attempts>=0&&attempts<30?20_000:null;
}
