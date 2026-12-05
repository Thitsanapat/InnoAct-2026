"""Fit the demo's routing head on multilingual E5 embeddings of synthetic cases."""

import argparse
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


TOOLS = Path(__file__).resolve().parent


def load_embeddings(model_dir, texts):
    tokenizer = Tokenizer.from_file(str(model_dir / 'tokenizer.json'))
    tokenizer.enable_truncation(128)
    tokenizer.enable_padding(pad_id=1, pad_token='<pad>')
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(model_dir / 'model_quantized.onnx'), options,
                                   providers=['CPUExecutionProvider'])
    embeddings = []
    for start in range(0, len(texts), 12):
        examples = tokenizer.encode_batch(['query: ' + text for text in texts[start:start + 12]])
        mask = np.asarray([example.attention_mask for example in examples], dtype=np.int64)
        ids = np.asarray([example.ids for example in examples], dtype=np.int64)
        inputs = {'input_ids': ids, 'attention_mask': mask, 'token_type_ids': np.zeros_like(ids)}
        output, *_ = session.run(None, {port.name: inputs[port.name] for port in session.get_inputs()})
        pooled = (output * mask[..., None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
        embeddings.extend(pooled / np.linalg.norm(pooled, axis=1, keepdims=True))
    return np.asarray(embeddings)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model_dir', type=Path, help='Directory with tokenizer.json and model_quantized.onnx')
    parser.add_argument('--evaluate', type=Path, help='JSON list of [transcript, expected route] cases')
    parser.add_argument('--scores', type=Path, help='Write raw scores from --evaluate for the Node routing test')
    args = parser.parse_args()
    training = json.loads((TOOLS / 'dispatch-training.json').read_text(encoding='utf-8'))
    extra = json.loads((TOOLS / 'dispatch-semantic-training.json').read_text(encoding='utf-8'))
    labels = list(training)
    labeled = [(index, text) for index, label in enumerate(labels) for text in training[label] + extra[label]]
    tests = json.loads(args.evaluate.read_text(encoding='utf-8')) if args.evaluate else []
    embeddings = load_embeddings(args.model_dir, [text for _, text in labeled] + [text for text, _ in tests])
    train = embeddings[:len(labeled)]
    targets = np.eye(len(labels))[[index for index, _ in labeled]]
    center = train.mean(axis=0)
    centered = train - center
    priors = targets.mean(axis=0)
    weights = centered.T @ np.linalg.solve(centered @ centered.T + 0.04 * np.eye(len(train)), targets - priors)
    bias = priors - center @ weights
    head = {'labels': labels, 'weights': weights.T.round(6).tolist(), 'bias': bias.round(6).tolist()}
    output = TOOLS.parent / 'web' / 'dispatch-semantic-head.json'
    output.write_text(json.dumps(head, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{output.name}: {len(labeled)} synthetic training examples, {output.stat().st_size} bytes')
    results = []
    for (text, expected), scores in zip(tests, embeddings[len(labeled):] @ weights + bias):
        best, runner_up = np.argsort(scores)[-2:][::-1]
        print(f'{expected:7} {labels[best]:7} {scores[best]:.3f} {scores[best] - scores[runner_up]:.3f} {text}')
        results.append({'text': text, 'expected': expected, 'scores': dict(zip(labels, scores.tolist()))})
    if args.scores:
        args.scores.write_text(json.dumps(results, ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    main()
