// Matching a Spotify track to another service's song: by recording code (ISRC), then by
// title, artist and length across scripts. Song and artist names here are real; no lyrics.
import { describe, expect, it } from 'vitest';
import { artistAcross, artistScore, bestMatch, creditNames, isIsrc, isMatch, isrcHit, latinize, matchEvidence, titleAcross, titleParts, titleScore } from '../../src/background/lyrics/match';

const song = (name: string, artists: string[], durationS: number) => ({ name, artists, durationMs: durationS * 1000 });

describe('names across scripts', () => {
  it('writes names in Latin letters', () => {
    expect(latinize('송하영')).toMatch(/song\s*ha\s*yeong/i);
    expect(latinize('Arijit Singh')).toBe('Arijit Singh');
    expect(latinize('अरिजीत सिंह').toLowerCase()).toMatch(/arij[ie]+t/);
  });

  it('matches an artist written in another script or spelling', () => {
    expect(artistAcross(['SONG HA YOUNG (fromis_9)'], '송하영 (프로미스나인)')).toBeGreaterThanOrEqual(0.5);
    expect(artistAcross(['Arijit Singh'], 'अरिजीत सिंह')).toBeGreaterThanOrEqual(0.5);
    expect(artistAcross(['Arijit Singh'], 'Shreya Ghoshal')).toBeLessThan(0.3);
  });

  it('matches a title written in another script', () => {
    expect(titleAcross('Tabun', 'たぶん')).toBeGreaterThanOrEqual(0.8);
    expect(titleAcross('Tabun', 'Yoru ni Kakeru')).toBeLessThan(0.5);
  });
});

describe('titles', () => {
  it('are never matched as letters inside another word', () => {
    // "Art" was a near match for "Heart" until 2026-11-14 (a substring check).
    expect(titleScore('Art', 'Heart')).toBe(0);
    expect(titleScore('Stay', 'Yesterday')).toBe(0);
    expect(titleScore('Her', 'Cherry')).toBe(0);
    expect(titleScore('U', 'Umbrella')).toBe(0);
    expect(isMatch(song('Art', ['Painter'], 200), { title: 'Heart', artist: 'Painter', durationS: 200 })).toBe(false);
  });

  it('are a near match as whole words inside a longer title: a version, or the title in two scripts', () => {
    expect(titleScore('Butter', 'Butter (Hotter Remix)')).toBe(0.85);
    expect(titleScore('まどろみ', 'まどろみ - Madoromi')).toBe(0.85);
    expect(titleScore('봄날', '봄날 (Spring Day)')).toBe(0.85);
    expect(titleScore('DDU-DU DDU-DU', '뚜두뚜두 (DDU-DU DDU-DU)')).toBe(0.85);
  });

  it('are another song when one title only starts with the other', () => {
    // Whole words inside a longer title used to be a near match, whatever the rest said (2026-11-17).
    expect(titleScore('Love', 'Love Story')).toBeLessThan(0.6);
    expect(titleScore('Stay', 'Stay With Me')).toBeLessThan(0.6);
    expect(titleScore('Runaway', 'Runaway Baby')).toBeLessThan(0.6);
    expect(isMatch(song('Love', ['Lana Del Rey'], 272), { title: 'Love Story', artist: 'Lana Del Rey', durationS: 271 })).toBe(false);
    expect(isMatch(song('Stay', ['Rihanna'], 240), { title: 'Stay With Me', artist: 'Rihanna', durationS: null })).toBe(false);
  });

  it('are read as a name and its notes: brackets, and what follows a dash', () => {
    expect(titleParts('Butter (Hotter Remix)')).toEqual({ name: 'butter', notes: ['hotter remix'] });
    expect(titleParts('봄날 (Spring Day)')).toEqual({ name: '봄날', notes: ['spring day'] });
    expect(titleParts('(Intro)')).toEqual({ name: 'intro', notes: [] });
    expect(titleScore('Spring Day', '봄날 (Spring Day)')).toBe(0.85);
    expect(titleScore('まどろみ', 'まどろみ Madoromi')).toBe(0.85);
    expect(titleScore("(I Can't Get No) Satisfaction", 'Satisfaction')).toBe(0.85);
  });

  it('are the same title whatever the case, punctuation, or version note', () => {
    expect(titleScore('Kesariya', 'KESARIYA')).toBe(1);
    expect(titleScore('Kesariya (From "Brahmastra")', 'Kesariya')).toBe(1);
    expect(titleScore("Don't Stop Me Now - Remastered 2011", 'Dont Stop Me Now')).toBeGreaterThanOrEqual(0.5);
  });
});

describe('artist names', () => {
  it('are compared whole, never as letters inside another name', () => {
    // Each of these scored 1 until 2026-11-14 (a substring check): the artist check was off
    // for artists with short names.
    expect(artistScore(['V'], 'Olivia Rodrigo')).toBe(0);
    expect(artistScore(['IU'], 'Sirius')).toBe(0);
    expect(artistScore(['Ado'], 'Adolescents')).toBe(0);
    expect(artistScore(['Mina'], 'Carmina Burana Orchestra')).toBe(0);
    expect(artistScore(['RM'], 'Carmen')).toBe(0);
    // Six letters in another order are another name.
    expect(artistScore(['Listen'], 'Silent')).toBe(0);
    expect(isMatch(song('Home', ['V'], 190), { title: 'Home', artist: 'Vince Gill', durationS: 191 })).toBe(false);
    expect(isMatch(song('Love', ['Ado'], 200), { title: 'Love', artist: 'Adolescents', durationS: 200 })).toBe(false);
  });

  it('are found among the artists a credit lists', () => {
    expect(artistScore(['V'], 'Jung Kook & V')).toBe(1);
    expect(artistScore(['IU'], 'IU, SUGA')).toBe(1);
    expect(artistScore(['SUGA'], 'IU feat. SUGA')).toBe(1);
    expect(artistScore(['Bruno Mars'], 'Lady Gaga & Bruno Mars')).toBe(1);
    expect(artistScore(['米津玄師'], '米津玄師、菅田将暉')).toBe(1);
    expect(artistScore(['IU'], 'IU (아이유)')).toBe(1);
    expect(artistScore(['V'], 'V')).toBe(1);
  });

  it('may hold a separator themselves', () => {
    expect(artistScore(['Tyler, The Creator'], 'Tyler, The Creator')).toBe(1);
    expect(artistScore(['Tyler, The Creator'], 'Tyler, The Creator & A$AP Rocky')).toBe(1);
    expect(artistScore(['Simon & Garfunkel'], 'Simon & Garfunkel')).toBe(1);
    expect(artistScore(['AC/DC'], 'AC/DC')).toBe(1);
    expect(creditNames('Tyler, The Creator & A$AP Rocky')).toEqual(expect.arrayContaining(['tyler the creator', 'a ap rocky']));
  });

  it('are the same spaced differently, with a word more, or in the other order', () => {
    expect(artistScore(['SONG HA YOUNG (fromis_9)'], 'SONG HAYOUNG')).toBe(1);
    expect(artistScore(['SONG HA YOUNG (fromis_9)'], 'Hayoung Song')).toBe(1);
    expect(artistScore(['BLACKPINK'], 'BLACK PINK')).toBe(1);
    // A name inside a longer credit, as whole words: likely, not certain.
    expect(artistScore(['Florence and the Machine'], 'Florence and the Machine with Friends')).toBeGreaterThanOrEqual(0.8);
    expect(artistScore(['Dean'], 'Dean Martin')).toBeLessThan(1);
  });
});

describe('deciding on a candidate', () => {
  const meta = song('Kesariya', ['Arijit Singh'], 268);

  it('accepts an artist written in another script, never a different artist', () => {
    expect(isMatch(meta, { title: 'Kesariya', artist: 'अरिजीत सिंह', durationS: 268 })).toBe(true);
    expect(isMatch(meta, { title: 'Kesariya', artist: 'श्रेया घोषाल', durationS: 268 })).toBe(false);
    expect(isMatch(meta, { title: 'Kesariya', artist: 'Shreya Ghoshal', durationS: 268 })).toBe(false);
  });

  it('accepts a weaker artist match only when the lengths agree within 2 s', () => {
    const sid = song('Kannaana Kanne', ['Sid Sriram'], 255);
    expect(isMatch(sid, { title: 'Kannaana Kanne', artist: 'Siddharth Sriram', durationS: 256 })).toBe(true);
    expect(isMatch(sid, { title: 'Kannaana Kanne', artist: 'Siddharth Sriram', durationS: 258 })).toBe(false);
    expect(isMatch(sid, { title: 'Kannaana Kanne', artist: 'Siddharth Sriram', durationS: null })).toBe(false);
  });

  it('never takes a song more than 3 s longer or shorter, or an instrumental', () => {
    expect(isMatch(meta, { title: 'Kesariya', artist: 'Arijit Singh', durationS: 280 })).toBe(false);
    expect(isMatch(meta, { title: 'Kesariya (Instrumental)', artist: 'Arijit Singh', durationS: 268 })).toBe(false);
  });

  it('chooses the best candidate, not the first acceptable one', () => {
    const first = { title: 'Kesariya - Lofi', artist: 'Arijit Singh', durationS: 270 };
    const right = { title: 'Kesariya', artist: 'Arijit Singh', durationS: 268 };
    expect(matchEvidence(meta, first).ok).toBe(true);
    expect(bestMatch(meta, [first, right])).toBe(right);
  });
});

describe('the ISRC lookup', () => {
  const meta = song('Give U the Universe', ['SONG HA YOUNG (fromis_9)'], 181);

  it('takes the top result when its length and a name agree', () => {
    expect(isrcHit(meta, { title: 'Give U the Universe', artist: 'Hayoung Song', durationS: 181 })).toBe(true);
    expect(isrcHit(meta, { title: '우주를 줄게', artist: '송하영', durationS: 182 })).toBe(true);
  });

  it('refuses a top result that only happens to be as long', () => {
    expect(isrcHit(meta, { title: 'Jbghtbjhggb', artist: 'Sahid khan', durationS: 181 })).toBe(false);
    expect(isrcHit(meta, { title: 'Give U the Universe', artist: 'Hayoung Song', durationS: 195 })).toBe(false);
    expect(isrcHit(meta, { title: 'Give U the Universe (Instrumental)', artist: 'Hayoung Song', durationS: 181 })).toBe(false);
    expect(isrcHit(meta, undefined)).toBe(false);
  });

  it('recognizes an ISRC', () => {
    expect(isIsrc('GBAHS1600463')).toBe(true);
    expect(isIsrc('kra382357001')).toBe(true);
    expect(isIsrc('not an isrc')).toBe(false);
    expect(isIsrc(undefined)).toBe(false);
  });
});
