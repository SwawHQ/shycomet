import fs from 'node:fs';
import path from 'node:path';
import {readNavigationResource} from '../../../_shared/html/breadcrumb.mjs';

export function collectionPayload(directory,logicalPath,href) {
  const resources=path.join(directory,'columns');
  for(const name of fs.readdirSync(resources)) {
    if(!/^by-path-[a-f0-9]{64}\.json$/.test(name))continue;
    const column=readNavigationResource(fs.readFileSync(path.join(resources,name),'utf8'));
    if(column.logicalPath===logicalPath&&column.href===href)return column;
  }
  throw new Error('Missing shared collection '+logicalPath+' at '+href);
}
