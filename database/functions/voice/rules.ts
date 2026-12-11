// Youth-protection rule for voice calls, shared by the voice function and its tests (no imports on purpose).
//
// "no_one_on_one": a call may never be one adult (an active mentor) alone with one student. Nobody can join a call
// that would end up like that, and a call that becomes like that because others left is ended by the server.
// "off": no check. Either way the app warns when only one adult is in a call with students (FIRST asks for two).

export type VoiceRule = 'no_one_on_one' | 'off';
export interface Person {
  adult: boolean;
}

/** True when these people together are one adult alone with one student. */
export function isOneOnOne(people: Person[]): boolean {
  return people.length === 2 && people.filter((p) => p.adult).length === 1;
}

/** Why `joining` can't join a call with `others` in it under `rule`, or null if they can. */
export function joinProblem(rule: string, others: Person[], joining: Person): string | null {
  if (rule !== 'no_one_on_one') return null;
  if (!isOneOnOne([...others, joining])) return null;
  return joining.adult
    ? 'Only one student is in this call. FIRST Youth Protection: a mentor can’t be alone with one student. Wait until someone else joins, or bring another person with you.'
    : 'Only one mentor is in this call. FIRST Youth Protection: a student can’t be alone with one mentor. Wait until someone else joins.';
}

/** Should the server end a call with these people in it under `rule`? */
export function mustEnd(rule: string, people: Person[]): boolean {
  return rule === 'no_one_on_one' && isOneOnOne(people);
}

/** Channel id from a LiveKit room name ("teamhub-voice-<uuid>"), or null for rooms that aren't ours. */
export function channelOfRoom(room: string | undefined): string | null {
  const m = /^teamhub-voice-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(room ?? '');
  return m ? m[1] : null;
}
