export default function UnavailableIcon() {
  throw Object.assign(new Error('Corpus adapter: vector icon font rendering is not implemented'), {
    code: 'RNW_CORPUS_ADAPTER_UNAVAILABLE',
  });
}
