export async function install(vm,tool){
  for(const [name,bytes] of tool) await vm.create_file('/'+name,Uint8Array.fromBase64(bytes));
  await new Promise((resolve,reject)=>{
   let line='';
   const timer=setTimeout(()=>reject(Error('Tool setup timeout')),15000);
   const handler=b=>{
    if(b===10){
     if(line==='TINY_READY'){clearTimeout(timer);vm.remove_listener('serial0-output-byte',handler);resolve();}
     line='';
    } else if(b!==13)line=(line+String.fromCharCode(b)).slice(-64);
   };
   vm.add_listener('serial0-output-byte',handler);
   vm.serial0_send('mkdir -p /tmp/tiny/include && cp /mnt/host/*.h /tmp/tiny/include/ && cp /mnt/host/tcc /mnt/host/libtcc1.a /tmp/tiny/ && chmod 700 /tmp/tiny/tcc && echo TINY_READY\n');
  });
}
