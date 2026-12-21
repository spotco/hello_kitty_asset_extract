import test from 'node:test';
import assert from 'node:assert/strict';

import { SoundEngine, BGM_TRACKS } from '../Game/core/audio.js';

test('BGM track registry maps all five approved tracks to Game/assets/audio paths', () => {
  assert.deepEqual(Object.keys(BGM_TRACKS).sort(), [
    'blossom_garden',
    'cloudrest_heights',
    'inside_house',
    'overworld',
    'starlight_beach',
  ]);
  for (const [id, path] of Object.entries(BGM_TRACKS)) {
    assert.equal(path, `./assets/audio/${id}.mp3`);
  }
});

test('setMusicTrack records desired track and is a safe no-op in headless Node', () => {
  const sound = new SoundEngine(false);
  assert.doesNotThrow(() => sound.setMusicTrack('overworld'));
  assert.equal(sound._desiredTrack, 'overworld');
  assert.equal(sound._currentTrack, null); // no window/fetch -> nothing starts
  assert.doesNotThrow(() => sound.setMusicTrack('starlight_beach'));
  assert.equal(sound._desiredTrack, 'starlight_beach');
  assert.doesNotThrow(() => sound.setMusicTrack(null));
  assert.equal(sound._desiredTrack, null);
  assert.doesNotThrow(() => sound.setMusicTrack('not_a_track'));
  assert.equal(sound._desiredTrack, null); // invalid ids are ignored
});

test('setMuted / setBgmDucked / unlockAudio / dispose are safe without a browser', () => {
  const sound = new SoundEngine(true);
  assert.equal(sound.muted, true);
  assert.doesNotThrow(() => sound.setMusicTrack('inside_house'));
  assert.doesNotThrow(() => sound.setMuted(false));
  assert.equal(sound.muted, false);
  assert.doesNotThrow(() => sound.setBgmDucked(true));
  assert.equal(sound._bgmDucked, true);
  assert.doesNotThrow(() => sound.setBgmDucked(false));
  assert.doesNotThrow(() => sound.unlockAudio());
  assert.doesNotThrow(() => sound.dispose());
  assert.equal(sound._desiredTrack, null);
  assert.equal(sound._currentTrack, null);
});

test('existing SFX methods remain safe no-ops in headless Node', () => {
  const sound = new SoundEngine(false);
  assert.doesNotThrow(() => {
    sound.playTone(440);
    sound.playPickup(1);
    sound.playQuestFanfare();
    sound.playDialogueBlip();
    sound.playPlaceProp();
    sound.playPortal();
    sound.playOutfitSparkle();
  });
});
