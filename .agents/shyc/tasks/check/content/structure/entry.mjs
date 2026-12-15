import {parseArguments} from '../../../_shared/arguments.mjs';
import {checkStructure} from './run.mjs';

const spec={
  command:'check/content/structure',
  positional:{name:'site',default:'.'},
  options:[{name:'buildDrafts'}]
};
try {
  const {site,buildDrafts}=parseArguments(spec,process.argv.slice(2));
  process.exitCode=await checkStructure(site,{buildDrafts});
} catch(error){console.error(`[shyc] ${error.message}`);process.exitCode=1;}
