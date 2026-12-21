import { parsePricingFile } from './parser';
import type { NumberLocale, ParseResult } from './types';

export interface ParseWorkerRequest {
  id: number;
  file: File;
  locale: NumberLocale;
}

export interface ParseWorkerResponse {
  id: number;
  result?: ParseResult;
  error?: string;
}

self.onmessage = async (event: MessageEvent<ParseWorkerRequest>) => {
  const { id, file, locale } = event.data;
  try {
    const result = await parsePricingFile(file, locale);
    const response: ParseWorkerResponse = { id, result };
    self.postMessage(response);
  } catch (err) {
    const response: ParseWorkerResponse = {
      id,
      error: err instanceof Error ? err.message : 'Unable to parse file.',
    };
    self.postMessage(response);
  }
};
