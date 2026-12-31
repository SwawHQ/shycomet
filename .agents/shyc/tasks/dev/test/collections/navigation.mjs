import fs from 'node:fs';
import path from 'node:path';
import {readNavigationResource} from '../../../_shared/html/breadcrumb.mjs';

export function collectionPayload(directory,logicalPath,href) {
  const file=path.join(directory,decodeURIComponent(href),'column.json');
  const column=readNavigationResource(fs.readFileSync(file,'utf8'));
  if(column.logicalPath===logicalPath&&column.href===href)return column;
  throw new Error('Missing shared collection '+logicalPath+' at '+href);
}
