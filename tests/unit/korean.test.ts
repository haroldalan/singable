// The Korean engine (src/background/text/korean.ts): words by the sound change they show.
// Common words and endings, not lyrics.
import { describe, expect, it } from 'vitest';
import { romanizeKorean } from '../../src/background/text/korean';

const check = (cases: Record<string, string>) => {
  for (const [hangul, latin] of Object.entries(cases)) expect(`${hangul} ${romanizeKorean(hangul)}`).toBe(`${hangul} ${latin}`);
};

describe('romanizeKorean', () => {
  it('writes each syllable by the Revised Romanization', () => {
    check({ 사랑해: 'saranghae', 눈물: 'nunmul', 심장: 'simjang', 별빛: 'byeolbit', 의미: 'uimi', 너의: 'neoui', 희망: 'huimang', 무늬: 'munui', 뭐: 'mwo', 왜: 'wae', 춰: 'chwo', 예쁜: 'yeppeun', 빨리: 'ppalli', 달려: 'dallyeo', 라타타타: 'ratatata' });
  });
  it('carries a final consonant to a following vowel', () => {
    check({ 있어: 'isseo', 웃어: 'useo', 옷이: 'osi', 꽃이: 'kkochi', 밖에: 'bakke', 낮에: 'naje', 부엌에: 'bueoke', 무릎이: 'mureupi', 꿈을: 'kkumeul', 음악의: 'eumagui', 맛있어: 'masisseo', 멋있어: 'meosisseo' });
    check({ 읽어: 'ilgeo', 앉아: 'anja', 젊은: 'jeolmeun', 삶이: 'salmi', 닮은: 'dalmeun', 핥아: 'halta' });
  });
  it('does not write the tense consonant after ㅄ and ㄳ', () => {
    // "eopsseo", "eopssi", "gapssi" until 2026-11-23.
    check({ 없어: 'eopseo', 없이: 'eopsi', 없을: 'eopseul', 없었어: 'eopseosseo', 재미없어: 'jaemieopseo', 값이: 'gapsi', 몫이: 'moksi', 넋이: 'neoksi' });
    check({ 없다: 'eopda', 없고: 'eopgo', 먹다: 'meokda', 있다: 'itda', 학교: 'hakgyo', 할게: 'halge', 갈게: 'galge' });
  });
  it('does not add an ㄴ before 이, 야, 여, 요, 유', () => {
    // "pillyo", "yeonnin", "mannyak", "kkumninga", "hwakgin" until 2026-11-23.
    check({ 필요: 'piryo', 필요해: 'piryohae', 중요해: 'jungyohae', 연인: 'yeonin', 만약: 'manyak', 확인: 'hwagin', 책임: 'chaegim', 원인: 'wonin', 본인: 'bonin', 전율: 'jeonyul', 선율: 'seonyul', 환영: 'hwanyeong', 석양: 'seogyang', 종일: 'jongil', 동요: 'dongyo' });
    check({ 꿈인가: 'kkuminga', 사랑인가: 'saranginga', 행복인가: 'haengboginga', 사람인데: 'saraminde', 처음인: 'cheoeumin', 결말일까: 'gyeolmarilkka', 이별인: 'ibyeorin', 눈물인: 'nunmurin', 진심인: 'jinsimin', 답일까: 'dabilkka', 잔인한: 'janinhan', 움직여: 'umjigyeo' });
    check({ 일요일: 'iryoil', 월요일: 'woryoil', 금요일: 'geumyoil', 목요일: 'mogyoil', 기울여: 'giuryeo', 줄여: 'juryeo', 들여: 'deuryeo', 몰입: 'morip' });
  });
  it('adds it for the compound words that have it', () => {
    check({ 꽃잎: 'kkonnip', 꽃잎의: 'kkonnibui', 나뭇잎: 'namunnip', 한여름: 'hannyeoreum', 첫여름: 'cheonnyeoreum', 별일: 'byeollil', 웬일: 'wennil', 옛일: 'yennil', 솜이불: 'somnibul', 담요: 'damnyo' });
    check({ 맛없어: 'madeopseo', 첫인상: 'cheodinsang' });
  });
  it('merges or drops ㅎ', () => {
    check({ 좋아해: 'joahae', 좋은: 'joeun', 많이: 'mani', 않아: 'ana', 괜찮아: 'gwaenchana', 싫어: 'sireo', 잃어: 'ireo', 놓아: 'noa', 넣어: 'neoeo', 닿을: 'daeul', 쌓여: 'ssayeo' });
    check({ 좋다: 'jota', 놓고: 'noko', 그렇게: 'geureoke', 어떻게: 'eotteoke', 이렇게: 'ireoke', 그렇지: 'geureochi', 많고: 'manko', 싫지: 'silchi', 좋네: 'jonne', 않는: 'anneun', 끓는: 'kkeulleun' });
    check({ 못해: 'motae', 축하해: 'chukahae', 입학: 'ipak', 맏형: 'matyeong', 밝혀: 'balkyeo', 앉혀: 'anchyeo', 넓혀: 'neolpyeo', 닫혀: 'dachyeo', 굳혀: 'guchyeo', 전화: 'jeonhwa', 결혼: 'gyeolhon', 안녕히: 'annyeonghi' });
  });
  it('turns ㄷ and ㅌ before 이 into j and ch', () => {
    check({ 같이: 'gachi', 굳이: 'guji', 끝이: 'kkeuchi', 붙여: 'buchyeo', 맏이: 'maji' });
  });
  it('sounds a final as one of seven', () => {
    check({ 꽃: 'kkot', 밖: 'bak', 부엌: 'bueok', 앞: 'ap', 낮: 'nat', 몇: 'myeot', 삶: 'sam', 닭: 'dak', 여덟: 'yeodeol', 값: 'gap', 읽다: 'ikda', 읽고: 'ilgo', 밝게: 'balge', 밝다: 'bakda', 넓다: 'neolda', 밟다: 'bapda', 밟지: 'bapji', 젊다: 'jeomda' });
  });
  it('makes nasals and ㄹ meet as they are sung', () => {
    check({ 합니다: 'hamnida', 국물: 'gungmul', 먹는: 'meongneun', 닫는: 'danneun', 있는: 'inneun', 없는: 'eomneun', 없네: 'eomne', 첫눈: 'cheonnun', 빛나: 'binna', 끝나: 'kkeunna', 옛날: 'yennal', 거짓말: 'geojinmal', 숨었네: 'sumeonne' });
    check({ 신라: 'silla', 연락: 'yeollak', 설날: 'seollal', 별난: 'byeollan', 심리: 'simni', 독립: 'dongnip', 장르: 'jangneu', 속력: 'songnyeok', 능력: 'neungnyeok' });
  });
  it('leaves everything that is not Hangul as written', () => {
    expect(romanizeKorean('사랑해… 💜 Café 2x')).toBe('saranghae… 💜 Café 2x');
    expect(romanizeKorean('오늘 밤 tonight, 같이')).toBe('oneul bam tonight, gachi');
    expect(romanizeKorean('ㅋㅋㅋ ㅠㅠ')).toBe('kkk yuyu');
  });
});
