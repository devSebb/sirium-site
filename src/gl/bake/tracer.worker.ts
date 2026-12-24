import { trace, type Job } from './tracer';

/** Runs one share of the bake off the main thread. Development only. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Job>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = (event) => {
  const result = trace(event.data, (done) => scope.postMessage({ done }));
  scope.postMessage(result, [result.light.buffer, result.valid.buffer]);
};
