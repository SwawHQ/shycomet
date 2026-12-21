import {parseArguments} from '../../_shared/arguments.mjs';
import {usageError} from '../../_shared/usage.mjs';
import {benchmark} from './run.mjs';

try{
  const {pages,compare}=parseArguments({command:'dev/bench',positional:{name:'pages',default:'1000'},
    options:[{name:'compare'}]},process.argv.slice(2));
  if(!/^[1-9]\d*$/.test(pages)||Number(pages)>10000)throw usageError('Expected 1 to 10000 pages.');
  await benchmark(Number(pages),compare);
}catch(error){
  console.error('[shyc] '+error.message);
  process.exitCode=1;
}
