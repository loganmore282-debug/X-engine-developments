// preload: Date shifted by KT_SHIFT_MS; SIGUSR2 adds 60s
let shift=Number(process.env.KT_SHIFT_MS||0); const D=Date;
global.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+shift);} static now(){return D.now()+shift;}};
process.on('SIGUSR2',()=>{shift+=60000;});
