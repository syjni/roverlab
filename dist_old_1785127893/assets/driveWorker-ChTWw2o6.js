(function(){function e(e){return Function(`
    "use strict";
    ${e}
    if (typeof drive !== 'function') {
      return null;
    }
    return drive;
    `)()}function t(t,n){let{type:r,payload:i}=n;if(r===`load-code`)try{let t=e(i.code);return typeof t==`function`?{nextState:{driveFn:t},response:{type:`load-success`,payload:{}}}:{nextState:{driveFn:null},response:{type:`load-error`,payload:{message:`drive(sensor) 함수를 찾을 수 없습니다.`}}}}catch(e){return{nextState:{driveFn:null},response:{type:`load-error`,payload:{message:e.message}}}}if(r===`run`){let{sensor:e,requestId:n}=i;if(typeof t.driveFn!=`function`)return{nextState:t,response:{type:`run-error`,payload:{requestId:n,message:`drive 함수가 아직 로드되지 않았습니다.`}}};try{return{nextState:t,response:{type:`run-result`,payload:{requestId:n,result:t.driveFn(e)}}}}catch(e){return{nextState:t,response:{type:`run-error`,payload:{requestId:n,message:e.message}}}}}return{nextState:t,response:{type:`unknown-message`,payload:{}}}}function n(){return{driveFn:null}}let r=n();self.onmessage=e=>{let{response:n,nextState:i}=t(r,e.data);r=i,self.postMessage(n)}})();