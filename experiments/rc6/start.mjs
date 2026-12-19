// Private test adapter. The normal lesson retains its pre-boot source check.
import {messageOnly,tinyCommand,tinyLibraries} from './eligibility.mjs';
import {restore} from './runtime.mjs';
import {connect} from '../guest.mjs';
import {bootProfile} from './profiles.mjs';
import {spec,options} from './trial.mjs';

function quickCompiler(guest,vm,notify) {
  const gcc='gcc -std=c17 -Wall -Wextra';
  const tcc=tinyCommand;
  let prepared=false;
  return {...guest, async run(script,input){
    if(!script.includes(gcc))return guest.run(script,input);
    if(!prepared && messageOnly(input)){
      notify('TinyCC');
      let command=script.replace(gcc,tcc);
      if(options.stdin) {
        // Preserve the last good executable. Only the compiler reads learner input.
        const fromFile='cat > main.c && '+tcc+' main.c -o next';
        if(!command.includes(fromFile))throw Error('Unexpected compile command');
        command=command.replace(fromFile,tcc+' -o next -');
      }
      command=command.replace(' && mv -f next compass',tinyLibraries+' && mv -f next compass');
      const result=await guest.run(command,input);
      if(result.expired || !result.status)return result;
    }
    if (!prepared) notify('Loading GCC…');
    performance.mark('gcc-fallback');
    await vm.prepareCompiler();
    notify('GCC');
    prepared=true;
    return guest.run(script,input);
  }};
}

export async function launch(signal,fail,{prepared=true,notify=()=>{}}={}) {
  const root='./linux/site/';
  if (prepared && spec) {
    const ready = await restore(root,fail,signal,spec);
    if (ready) {
      performance.mark('restored');
      if(options.eager) await ready.vm.prepareCompiler();
      return options.tiny ? quickCompiler(ready.guest,ready.vm,notify) : ready.guest;
    }
    performance.mark('fallback');
  }
  notify('Starting Linux with GCC…');
  const vm=await bootProfile('c-dev',root,fail,{signal});
  const guest=connect(vm);
  if(options.install) {
    try {
      const data=new Uint8Array(await (await fetch(new URL('tools.json',import.meta.url),{signal,redirect:'error'})).arrayBuffer());
      if(new Uint8Array(await crypto.subtle.digest('SHA-256',data)).toHex()!==options.install)throw Error('Compiler mismatch');
      const {install}=await import('./install.mjs');
      await guest.ready;
      await install(vm,JSON.parse(new TextDecoder().decode(data)));
      return quickCompiler(guest,vm,notify);
    }catch(e){await guest.close();throw e;}
  }
  await Promise.all([guest.ready,vm.prepareCompiler()]);
  notify('GCC');
  return guest;
}
