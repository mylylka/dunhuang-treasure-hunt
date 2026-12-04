export const musicEncounters = {
  music: { text: '哪里来的音乐声？', audioPath: 'traveler-voice/v001/music-question.mp3', duration: 2.8 },
  mural: { text: '好美的飞天啊！', audioPath: 'traveler-voice/v001/mural-admiration.mp3', duration: 2.3 },
} as const;
export const connectedMusicQuestion = {
  audioPath: 'traveler-voice/v003/music-question.mp3',
  backgroundLevel: .8,
} as const;
// Authored road gate immediately beyond the junction, beside the dune/rock group.
export const MUSIC_HEARING_GATE = { minX: 2.5, maxX: 6.5, minZ: 9.5, maxZ: 16 };
