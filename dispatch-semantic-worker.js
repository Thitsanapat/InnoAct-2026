import {env, pipeline} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;

const ready = Promise.all([
  pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
    revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', device: 'wasm', dtype: 'q8'
  }),
  fetch(new URL('./dispatch-semantic-head.json?v=1', import.meta.url)).then((response) => {
    if (!response.ok) throw new Error('Model weights unavailable');
    return response.json();
  })
]);
ready.then(() => postMessage({type: 'ready'}), (error) => {
  console.warn('CareCall semantic model is unavailable', error);
  postMessage({type: 'unavailable'});
});

let running = false;
self.onmessage = async ({data: {id, text}}) => {
  if (running) {
    postMessage({type: 'result', id, scores: null});
    return;
  }
  running = true;
  let scores = null;
  try {
    const [encode, {labels, weights, bias}] = await ready;
    const {data} = await encode('query: ' + text, {pooling: 'mean', normalize: true});
    if (data.length === weights[0].length) {
      scores = Object.fromEntries(labels.map((label, index) => [label,
        weights[index].reduce((total, weight, position) => total + weight * data[position], bias[index])]));
    }
  } catch {
    // The lightweight classifier still handles the request.
  } finally {
    running = false;
    postMessage({type: 'result', id, scores});
  }
};
