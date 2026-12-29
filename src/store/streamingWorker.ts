import { streamedContent, type Streaming } from './streamed';

self.onmessage = ({ data, ports: [answer] }: MessageEvent<Streaming>) => {
  streamedContent(data).then((saved) => answer.postMessage(saved), () => answer.postMessage(null));
};
