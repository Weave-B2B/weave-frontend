import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig(({ mode }) => {
 const env=loadEnv(mode,'.','WEAVE_')
 const names=['IDENTITY','PROJECT','CHANGE','BILLING'] as const
 const urls=names.map(name=>env[`WEAVE_${name}_URL`])
 if(urls.some(Boolean)&&!urls.every(Boolean))throw new Error('MSA 프록시는 WEAVE_IDENTITY_URL, WEAVE_PROJECT_URL, WEAVE_CHANGE_URL, WEAVE_BILLING_URL을 모두 지정해야 합니다.')
 const target=(url:string)=>({target:url,changeOrigin:true})
 const proxy:Record<string,{target:string;changeOrigin:boolean}>=urls.every(Boolean)?{
  '^/api/v1/(auth|users|companies|roles)([/?]|$)':target(urls[0]),
  '^/api/v1/projects/[^/]+/members([/?]|$)':target(urls[0]),
  '^/api/v1/billing([/?]|$)':target(urls[3]),
  '^/api/v1/projects/[^/]+/(change-requests|review-versions|request-items)([/?]|$)':target(urls[2]),
  '^/api/v1/projects([/?]|$)':target(urls[1]),
  '/api':target(urls[2]),
 }:{'/api':target(env.WEAVE_BACKEND_URL||'http://127.0.0.1:8080')}
 return {plugins:[react()],server:{host:'127.0.0.1',port:5173,strictPort:true,proxy},preview:{host:'127.0.0.1',port:5173,strictPort:true,proxy}}
})
