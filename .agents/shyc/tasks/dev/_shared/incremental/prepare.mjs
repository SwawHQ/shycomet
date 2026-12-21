import {renderSnapshot} from './snapshot.mjs';
import {stagePreview} from './stage.mjs';

// The caller admits the site, supplies a fresh path, starts shyc dev there
// and supervises writes. Never reuse this backend for structural edits.
export function preparePreview({directory,inputs,origin,hugo,goBin,environment,signal}) {
  return stagePreview({
    directory,inputs,
    renderSnapshot:root=>renderSnapshot({directory:root,origin,hugo,goBin,environment,signal})
  });
}
