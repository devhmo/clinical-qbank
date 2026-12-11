'use strict'

const accountApi = (() => {
  const origin = 'https://ehgohuvjokpaetjvmjpk.supabase.co'
  const publicKey = "sb_publishable_aBJcT_UwMCrqdBEWlDlXQw_CDgi5OSe"
  const authKey = 'casequire-auth-v1'
  function session() {
    try { return JSON.parse(localStorage.getItem(authKey) || 'null') } catch { return null }
  }
  function remember(result) {
    if (!result?.user?.id || !result.access_token || !result.refresh_token) throw Error('Incomplete account response.')
    localStorage.setItem(authKey, JSON.stringify({id:result.user.id,email:result.user.email,access:result.access_token,
      refresh:result.refresh_token,expires:Date.now()+result.expires_in*1000}))
  }
  async function request(path,options,token) {
    const headers = new Headers(options.headers)
    headers.set('apikey',publicKey)
    if (token) headers.set('Authorization','Bearer '+token)
    if (typeof options.body === 'string') headers.set('Content-Type','application/json')
    const response = await fetch(origin+path,{...options,headers,cache:'no-store',signal:AbortSignal.timeout(20000)})
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      const err = Error(data.msg || data.message || data.error_description || 'Account request failed.')
      err.status = response.status
      throw err
    }
    return response
  }
  async function sign(email,password,create) {
    const path = create ? '/auth/v1/signup?redirect_to='+encodeURIComponent(location.origin+location.pathname)
      : '/auth/v1/token?grant_type=password'
    const res = await request(path,{method:'POST',body:JSON.stringify({email,password})})
    const result = await res.json()
    if (!result.access_token && create) return false
    remember(result)
    return true
  }
  async function getToken(owner,stale) {
    return navigator.locks.request(authKey,async () => {
      const s = session()
      if (s?.id !== owner) throw Error('Sign in again to use this account.')
      if (s.expires > Date.now()+60000 && s.access !== stale) return s.access
      const res = await request('/auth/v1/token?grant_type=refresh_token',
        {method:'POST',body:JSON.stringify({refresh_token:s.refresh})})
      const result = await res.json()
      if (result.user?.id !== owner || session()?.id !== owner) throw Error('Account changed.')
      remember(result)
      return result.access_token
    })
  }
  async function signed(owner,path,options) {
    const token = await getToken(owner)
    try { return await request(path,options,token) }
    catch (e) {
      if (e.status !== 401) throw e
      return request(path,options,await getToken(owner,token))
    }
  }
  async function studyFile(file) {
    const owner = session()?.id
    if (!owner) throw Error('Sign in to open questions.')
    const url = '/api/study-file?file='+encodeURIComponent(file)
    const get = token => fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(30000)})
    const token = await getToken(owner)
    let response = await get(token)
    if (response.status === 401) response = await get(await getToken(owner,token))
    if (!response.ok) {
      const err = Error('Could not load private study content.')
      err.status = response.status
      throw err
    }
    return response
  }
  async function rpc(owner,name,body) {
    const res = await signed(owner,'/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(body)})
    if (name === 'casequire_changes') return res.json()
  }
  async function signOut(owner) {
    try { await signed(owner,'/auth/v1/logout?scope=local',{method:'POST'}) }
    catch (e) { if (![400,401,403].includes(e.status)) throw e }
    localStorage.removeItem(authKey)
  }
  return {authKey,session,sign,signed,rpc,signOut,studyFile}
})()
