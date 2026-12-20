// Скачивает модель распознавания речи (около 80 МБ): npm run model
import { mkdir, writeFile } from 'node:fs/promises';
const base = 'https://huggingface.co/onnx-community/whisper-base/resolve/main/';
const files = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'];
await mkdir('models/whisper-base/onnx', { recursive: true });
for (const f of files) {
  const r = await fetch(base + f);
  if (!r.ok) throw new Error(f + ': ' + r.status);
  await writeFile('models/whisper-base/' + f, Buffer.from(await r.arrayBuffer()));
  console.log(f);
}
