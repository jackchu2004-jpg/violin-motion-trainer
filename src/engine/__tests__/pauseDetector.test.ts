import { describe, expect, it } from 'vitest';
import { PauseDetector } from '../pauseDetector';

describe('PauseDetector state machine', () => {
  it('triggers after 5s of active bowing followed by 3s pause and enforces cooldown', () => {
    const detector = new PauseDetector({
      minActiveMs: 5000,
      pauseThresholdMs: 3000,
      cooldownMs: 6000,
    });

    let t = 0;
    detector.update(true, t);

    // Bow for 5.2 seconds
    for (let i = 0; i < 26; i++) {
      t += 200;
      const st = detector.update(true, t);
      expect(st.triggered).toBe(false);
    }

    // Pause for 2.6s -> counting down, not triggered yet
    for (let i = 0; i < 13; i++) {
      t += 200;
      const st = detector.update(false, t);
      expect(st.isCountingDown).toBe(true);
      expect(st.triggered).toBe(false);
    }

    // Reach 3.0s pause -> trigger!
    t += 200;
    detector.update(false, t);
    t += 200;
    const triggeredState = detector.update(false, t);
    expect(triggeredState.triggered).toBe(true);

    // Immediately after trigger (cooldown) -> should not re-trigger
    t += 400;
    const cooldownState = detector.update(false, t);
    expect(cooldownState.triggered).toBe(false);
    expect(cooldownState.isCountingDown).toBe(false);
  });
});
