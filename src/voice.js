// Распознавание речи в отдельном процессе: окно не подвисает, звук не покидает ПК
'use strict';
let asr;
async function load(dir) {
  const { pipeline, env } = require('@huggingface/transformers'); // require умеет читать из app.asar, import нет
  env.allowRemoteModels = false;
  env.localModelPath = dir;
  // 4 потока, чтобы не отбирать процессор у игры
  return pipeline('automatic-speech-recognition', 'whisper-base', { dtype: 'q8', session_options: { intraOpNumThreads: 4 } });
}
process.parentPort.on('message', async ({ data }) => {
  try {
    asr ??= load(data.dir);
    const r = await (await asr)(data.audio, { language: 'russian', task: 'transcribe' });
    process.parentPort.postMessage({ id: data.id, text: r.text.trim() });
  } catch (e) {
    asr = undefined;
    process.parentPort.postMessage({ id: data.id, error: e.message });
  }
});
