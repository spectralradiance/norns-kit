// The speech models the Norn apps use, each file with its size and fingerprint, at one version:
// whoever changes them on Hugging Face, the apps take only these. A fingerprint is a SHA-256, or for
// some small files the SHA-1 that Git knows them by, which is what Hugging Face publishes of them.

export interface Model {
  model: string
  version: string
  /** What it runs on; either, if it isn't said. Files can differ too: see `only`. */
  device?: 'webgpu' | 'wasm'
  files: [path: string, size: number, hash: string][]
}

/** Files of a model that only one device uses. */
export const only: Record<string, 'webgpu' | 'wasm'> = {
  'onnx/model_quantized.onnx': 'wasm',
}

/** Notices when someone is talking. */
export const SILERO: Model = {
  model: 'onnx-community/silero-vad',
  version: 'e71cae966052b992a7eca6b17738916ce0eca4ec',
  files: [
    [
      'onnx/model.onnx',
      2243022,
      'a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808',
    ],
  ],
}

/** Writes down what they said, on a graphics card. */
export const WHISPER_SMALL: Model = {
  model: 'onnx-community/whisper-small',
  version: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
  device: 'webgpu',
  files: [
    ['config.json', 2227, '457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18'],
    [
      'generation_config.json',
      3893,
      'f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0',
    ],
    [
      'onnx/decoder_model_merged_q4.onnx',
      233149327,
      '795c61b344576719c2b249cc9911c78b4cc552c8c6a5407be21a3380a0791b13',
    ],
    [
      'onnx/encoder_model_fp16.onnx',
      176607756,
      '5549cd8666ff4b694ceb128bfa48b95bdcceec29075cf2c2212f90002cc058de',
    ],
    [
      'preprocessor_config.json',
      339,
      'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
    ],
    ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
    [
      'tokenizer_config.json',
      282683,
      '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce',
    ],
  ],
}

/** Writes down what they said, on the processor. */
export const WHISPER_BASE: Model = {
  model: 'onnx-community/whisper-base',
  version: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
  device: 'wasm',
  files: [
    ['config.json', 2243, 'ce7faf5d5e56e82d4800e55f524582a525639ff7'],
    ['generation_config.json', 3832, 'a57cdbf036979f80bb7ff092a0fee6256a81d329'],
    [
      'onnx/decoder_model_merged_quantized.onnx',
      53693315,
      'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b',
    ],
    [
      'onnx/encoder_model_quantized.onnx',
      23201314,
      '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46',
    ],
    ['preprocessor_config.json', 339, '91876762a536a746d268353c5cba57286e76b058'],
    ['tokenizer.json', 2480466, '1e95340ff836fad1b5932e800fb7b8c5e6d78a74'],
    ['tokenizer_config.json', 282682, '25be523be5ac50a7671a77f55acba082459d6314'],
  ],
}

/** Speaks. */
export const KOKORO: Model = {
  model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
  version: '1939ad2a8e416c0acfeecc08a694d14ef25f2231',
  files: [
    ['config.json', 44, 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f'],
    [
      'onnx/model.onnx',
      325532232,
      '8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb',
    ],
    [
      'onnx/model_quantized.onnx',
      92361116,
      'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
    ],
    ['tokenizer.json', 3497, '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'],
    [
      'tokenizer_config.json',
      113,
      'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
    ],
    [
      'voices/af_alloy.bin',
      522240,
      'c4a6b876047fd7fb472edf4ebd63cfac7c3b958a7cae7c106e8f038ca6308c45',
    ],
    [
      'voices/af_aoede.bin',
      522240,
      '4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361',
    ],
    [
      'voices/af_bella.bin',
      522240,
      'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b',
    ],
    [
      'voices/af_heart.bin',
      522240,
      'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
    ],
    [
      'voices/af_jessica.bin',
      522240,
      'a240a5e3c15b43563d6e923bdca8ef5613a23471d9b77653694012435df23bd8',
    ],
    [
      'voices/af_kore.bin',
      522240,
      '9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e',
    ],
    [
      'voices/af_nicole.bin',
      522240,
      'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a',
    ],
    [
      'voices/af_nova.bin',
      522240,
      '18778272caa0d0eebaea251c35fd635f038434f9eee5e691d02a174bd328414f',
    ],
    [
      'voices/af_river.bin',
      522240,
      '00a2bcf82b1d86e8f19902ede58c65ccf6c0e43b44b7d74fad54e5d8933c9c30',
    ],
    [
      'voices/af_sarah.bin',
      522240,
      '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a',
    ],
    [
      'voices/af_sky.bin',
      522240,
      '4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9',
    ],
    [
      'voices/am_adam.bin',
      522240,
      '162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716',
    ],
    [
      'voices/am_echo.bin',
      522240,
      '3968b92c3c4cd1c4416dbded36c13eaa388a90d5788d02a13e4d781f5f8cf3c3',
    ],
    [
      'voices/am_eric.bin',
      522240,
      'e8b5be17edd1e3636901ce7598baafe2dc8dd8ff707a0c23bf9e461add7e2832',
    ],
    [
      'voices/am_fenrir.bin',
      522240,
      'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43',
    ],
    [
      'voices/am_liam.bin',
      522240,
      '52403be32fd047c6a44517cb0bcd6b134f2a18baa73e70ef41651e0eab921ade',
    ],
    [
      'voices/am_michael.bin',
      522240,
      '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
    ],
    [
      'voices/am_onyx.bin',
      522240,
      'da5d135b424164916d75a68ffb4c2abce3d7d5ccc82dd1ee6cf447ce286145e6',
    ],
    [
      'voices/am_puck.bin',
      522240,
      'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0',
    ],
    [
      'voices/am_santa.bin',
      522240,
      '61150cf726ab6c5ed7a99f90a304f91f5a72c00c592e89ec94e5df11c319227a',
    ],
    [
      'voices/bf_alice.bin',
      522240,
      '08afa6ba24da61ea5e8efa139e5aadc938d83f0a6da5a900adaf763ac1da5573',
    ],
    [
      'voices/bf_emma.bin',
      522240,
      '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
    ],
    [
      'voices/bf_isabella.bin',
      522240,
      '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f',
    ],
    [
      'voices/bf_lily.bin',
      522240,
      '5e0ee32ebe64a467124976b14e69590746f1c4ce41a12b587a50c862edfea335',
    ],
    [
      'voices/bm_daniel.bin',
      522240,
      '6b3194bbceffb746733cbc22c8f593dd44e401a71d53895a2dca891bc595a1e8',
    ],
    [
      'voices/bm_fable.bin',
      522240,
      'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1',
    ],
    [
      'voices/bm_george.bin',
      522240,
      'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
    ],
    [
      'voices/bm_lewis.bin',
      522240,
      'b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97',
    ],
  ],
}
