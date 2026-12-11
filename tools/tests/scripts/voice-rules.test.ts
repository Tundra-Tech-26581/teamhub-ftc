import { describe, expect, it } from 'vitest';
import { channelOfRoom, isOneOnOne, joinProblem, mustEnd } from '../../../database/functions/voice/rules.ts';

const adult = { adult: true };
const kid = { adult: false };

describe('voice call youth-protection rule', () => {
  it('spots one adult alone with one student, and only that', () => {
    expect(isOneOnOne([adult, kid])).toBe(true);
    expect(isOneOnOne([kid, kid])).toBe(false);
    expect(isOneOnOne([adult, adult])).toBe(false);
    expect(isOneOnOne([adult, kid, kid])).toBe(false);
    expect(isOneOnOne([adult])).toBe(false);
  });

  it('stops a join that would make a one-on-one, with a reason for adults and for students', () => {
    expect(joinProblem('no_one_on_one', [kid], adult)).toMatch(/mentor can’t be alone with one student/);
    expect(joinProblem('no_one_on_one', [adult], kid)).toMatch(/student can’t be alone with one mentor/);
    expect(joinProblem('no_one_on_one', [], adult)).toBeNull();
    expect(joinProblem('no_one_on_one', [kid, kid], adult)).toBeNull();
    expect(joinProblem('no_one_on_one', [adult, kid], adult)).toBeNull();
    expect(joinProblem('off', [kid], adult)).toBeNull();
  });

  it('ends a call left as a one-on-one, unless the rule is off', () => {
    expect(mustEnd('no_one_on_one', [adult, kid])).toBe(true);
    expect(mustEnd('no_one_on_one', [kid])).toBe(false);
    expect(mustEnd('off', [adult, kid])).toBe(false);
  });

  it('only handles TeamHub voice rooms', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(channelOfRoom(`teamhub-voice-${id}`)).toBe(id);
    expect(channelOfRoom(`other-${id}`)).toBeNull();
    expect(channelOfRoom(`teamhub-voice-${id}x`)).toBeNull();
    expect(channelOfRoom(undefined)).toBeNull();
  });
});
