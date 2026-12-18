const { defaults } = require('../../cloudfunctions/api/content')
const recruitmentFields = require('../../cloudfunctions/api/test/job-fixture')
const dictionary = key => defaults.dictionaries[key] || []
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
function component(file, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'var component =')
  const context = vm.createContext({ SelectionSheet: {}, PlatformNotice: {}, ...globals, contentDictionary: globals.dictionary })
  vm.runInContext(source, context)
  return context.component
}

test('all accounts see home, publish and mine at stable navigation indexes', () => {
  const session = { userInfo: null }
  const c = component('components/app-tabbar.vue', { content: { tabs: [] }, session })
  const state = c.data()
  assert.equal(c.computed.visibleTabs.call(state).map(t => t.index).join(','), '0,1,2')
  session.userInfo = { userType: 'worker' }
  assert.equal(c.computed.visibleTabs.call(state).map(t => t.index).join(','), '0,1,2')
  session.userInfo = { userType: 'employer' }
  assert.equal(c.computed.visibleTabs.call(state).map(t => t.index).join(','), '0,1,2')
})

test('publishing gate waits for a verified session and admits ordinary accounts', () => {
  const session = { authReady: false, userInfo: { id: 'ordinary-user', userType: 'worker' } }
  const c = component('components/auth-gate.vue', { session })
  const state = c.data()
  assert.equal(c.computed.authenticated.call(state), false)
  session.authReady = true
  assert.equal(c.computed.authenticated.call(state), true)
  const events = []
  c.watch.authenticated.handler.call({ $emit: event => events.push(event) }, true)
  assert.deepEqual(events, ['ready'])
  session.userInfo.needsProfile = true
  assert.equal(c.computed.authenticated.call(state), false)
  assert.equal(c.computed.authenticated.call({ ...state, allowIncomplete: true }), true)
  session.userInfo = null
  assert.equal(c.computed.authenticated.call(state), false)
  c.watch.authenticated.handler.call({ $emit: event => events.push(event) }, false)
  assert.equal(events.length, 1)
})

test('cancelled worker contact confirmation never requests or reveals contact information', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/utils/worker-contact.js'), 'utf8').replace(/^import .*$/gm, '').replace('export ', '')
  let calls = 0
  const context = vm.createContext({ api: { unlockWorkerContact() { calls++; throw new Error('Must not unlock') } }, uni: { showModal(options) { options.success({ confirm: false }) } } })
  vm.runInContext(source, context)
  assert.equal(await context.contactWorker({ id: 'resume', contactAvailable: true, contactUnlocked: false, unlockCost: 5 }), null)
  assert.equal(calls, 0)
})


const labelFor = (key, value, fallback = '') => dictionary(key).find(x => String(x.value) === String(value))?.label || fallback
function composer(globals = {}) {
  const context = vm.createContext({ labelFor, ...require('../../cloudfunctions/api/contact-text.cjs') })
  for (const file of ['utils/job.js','utils/post.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file),'utf8').replace(/^import .*$/gm,'').replace(/^export /gm,''),context)
  const c = component('components/job-form.vue', { ...context, ...globals })
  const state = c.data()
  Object.entries(c.methods).forEach(([key,fn]) => { state[key] = fn.bind(state) })
  Object.entries(c.computed).forEach(([key,fn]) => Object.defineProperty(state,key,{ get: fn.bind(state) }))
  state.loading = false
  Object.assign(state.form, { title: '测试标题', contactName: '张', contactPhone: '13900001111' })
  return { c, state, context }
}
test('text composer validates content and phone without requiring old recruitment conditions', () => {
 const {state} = composer()
 assert.match(state.validate(),/招工内容/)
 state.form.intro = '现场安装，包住；有经验者优先'
 assert.equal(state.validate(),'')
 state.form.intro = 'a'.repeat(5001)
 assert.match(state.validate(),/5000/)
 state.form.intro = '联系 +86 138-0013-8000'
 assert.equal(state.phone,'13900001111')
})

test('composer removes contacts on blur and before submit without changing contact fields', async () => {
 let payload, notifications=0
 const {state}=composer({api:{publishJob:async data=>{payload=data}},uni:{showToast(){notifications++},showModal:o=>o.complete(),navigateTo(){}}})
 state.form.contactWechat='confirmed_wx'
 state.form.title='测试标题'; state.form.intro='现场施工，日薪500\nwx:other_wx\n电话13800138000'
 state.cleanBody()
 assert.equal(state.form.intro,'现场施工，日薪500');assert.equal(notifications,1)
 assert.equal(state.phone,'13900001111');assert.equal(state.form.contactWechat,'confirmed_wx')
 state.form.intro+='\n微信new_account'
 await state.submit()
 assert.equal(payload.intro,'现场施工，日薪500');assert.equal(payload.contactWechat,'confirmed_wx')
 payload=undefined;state.form.title='测试标题';state.form.intro='微信：only_account'
 await state.submit()
 assert.equal(payload,undefined);assert.match(state.submitError,/招工内容/)
})

test('blur cleans the latest native value and ignores input delayed by the component throttle', () => {
 const {state}=composer({uni:{showToast(){}}})
 state.onBodyInput({timeStamp:10,detail:{value:'日薪500'}})
 state.onBodyBlur({timeStamp:30,detail:{value:'日薪500\n微信late_input'}})
 state.onBodyInput({timeStamp:20,detail:{value:'日薪500\n微信late_input'}})
 assert.equal(state.form.intro,'日薪500')
 assert.equal(state.bodyRevision,1)
 state.onBodyInput({timeStamp:40,detail:{value:'日薪500，包吃住'}})
 assert.equal(state.form.intro,'日薪500，包吃住')
})
test('editing converts legacy conditions to editable text and restores original post images', async () => {
 let job = { isOwner: true, ...recruitmentFields, title:'管工', intro:'原介绍', duration:'3个月', salary:500, salaryUnit:1, workArea:'厦门', contactName:'张', contactPhone:'13900001111', ageLimit:'22–48岁' }
 const {state} = composer({ api:{ getJobDetail: async () => ({data:job}) } })
 await state.loadJob('old')
 for (const text of ['原介绍','500元/天','3个月','项目一期施工现场','3–5年','22–48岁','包吃住','普通话']) assert.ok(state.form.intro.includes(text),text)
 assert.equal(state.validate(),'')
 job = { isOwner: true, contentFormat:'post', intro:'原文 13800138000', images:['https://signed.test/image'], contactName:'李', contactPhone:'13800138000' }
 await state.loadJob('post')
 assert.equal(state.form.intro,job.intro)
 assert.equal(state.uploaded[job.images[0]],job.images[0])
 assert.equal(state.phone,'13800138000')
})
for (const editingId of ['', 'own-post']) test(`${editingId ? 'editing' : 'publishing'} waits for review notice and prevents duplicate submissions`, async () => {
 let writes=0,modal,payload
 const destinations=[]
 const {state} = composer({ api:{publishJob:async data=>{writes++;payload=data},updateJob:async(id,data)=>{writes++;payload=data}}, uni:{showModal:options=>{modal=options},navigateTo:options=>destinations.push(options.url)} })
 state.editingId=editingId;state.form.intro='现场施工'
 const pending=state.submit()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(writes,1);assert.equal(state.submitting,true);assert.equal(destinations.length,0)
 assert.equal(payload.contentFormat,'post');assert.equal(payload.categoryId,undefined);assert.equal(payload.intro,'现场施工')
 assert.match(modal.title,/提交审核/);assert.match(modal.content,/审核通过后/)
 await state.submit();assert.equal(writes,1)
 modal.complete({confirm:true});await pending
 assert.equal(state.submitting,false);assert.deepEqual(destinations,['/pages/employer/jobManage'])
})
test('partial upload failure retains draft and reuses completed uploads on retry', async () => {
 const uploads=[];let fail=true,payload
 const {state} = composer({api:{ uploadFile:async path=>{uploads.push(path);if(path==='second'&&fail)throw Error('上传失败');return 'ghq://'+path},publishJob:async data=>{payload=data}},uni:{showModal:options=>options.complete(),navigateTo(){}}})
 state.form.title='测试标题'; state.form.intro='正文保留';state.images=['first','second']
 await state.submit()
 assert.match(state.submitError,/上传失败/);assert.equal(state.form.intro,'正文保留');assert.equal(state.images.length,2);assert.equal(payload,undefined)
 fail=false;await state.submit()
 assert.deepEqual(uploads,['first','second','second']);assert.equal(payload.images.join(','),'ghq://first,ghq://second');assert.equal(state.form.intro,'');assert.equal(state.images.length,0)
})
test('new posts prefill profile contacts and keep the phone independent from body text', async () => {
 const profile={nickname:'资料姓名',phone:'13900001111',wechat:'profile_wx'}
 const {state}=composer({loadContent:async()=>{},api:{getUserProfile:async()=>({data:profile})}})
 await state.initialize()
 assert.equal(state.form.contactName,profile.nickname);assert.equal(state.phone,profile.phone);assert.equal(state.form.contactWechat,profile.wechat)
 state.form.intro='项目联系人电话 13800138000'
 assert.equal(state.phone,profile.phone)
})
test('missing profile contact opens required fields and never uploads or publishes before completion', async () => {
 let opened=0,writes=0,uploads=0
 const {state}=composer({loadContent:async()=>{},api:{getUserProfile:async()=>({data:{nickname:'工友'}}),publishJob:async()=>{writes++},uploadFile:async()=>{uploads++}}})
 state.$nextTick=async()=>{};state.$refs={contactSheet:{open(){opened++}}}
 await state.initialize()
 assert.equal(opened,1);assert.equal(state.contactDraft.phone,'')
 state.form.title='测试标题'; state.form.intro='项目介绍';state.images=['local-image']
 await state.submit()
 assert.equal(opened,2);assert.equal(writes,0);assert.equal(uploads,0);assert.match(state.submitError,/联系方式/)
})
test('manual contact edits validate inline, preserve draft on cancellation and apply to this post', () => {
 let closed=0
 const {state}=composer()
 state.$refs={contactSheet:{open(){},close(){closed++}}}
 state.openContact();state.contactDraft.phone='123';state.saveContact()
 assert.match(state.contactError,/11位/);assert.equal(closed,0);assert.equal(state.phone,'13900001111')
 state.contactDraft.phone='13800138000';state.contactDraft.name='';state.saveContact()
 assert.match(state.contactError,/联系人/);assert.equal(closed,0)
 state.contactDraft.name='李师傅';state.contactDraft.wechat='hehai_2026';state.saveContact()
 assert.equal(state.phone,'13800138000');assert.equal(state.form.contactName,'李师傅');assert.equal(state.form.contactWechat,'hehai_2026');assert.equal(closed,1)
 state.openContact();state.contactDraft.phone='13700137000';state.openContact()
 assert.equal(state.contactDraft.phone,'13800138000')
 state.form.title='测试标题'; state.form.intro='另一联系电话 13600136000';assert.equal(state.phone,'13800138000')
})
test('editing a post restores its confirmed contact instead of overwriting it with profile data', async () => {
 const {state}=composer({loadContent:async()=>{},api:{getUserProfile:async()=>({data:{nickname:'资料姓名',phone:'13900001111'}}),getJobDetail:async()=>({data:{isOwner:true,contentFormat:'post',intro:'编辑内容 13600136000',contactName:'帖子联系人',contactPhone:'13800138000'}})}})
 state.jobId='editing-post'
 await state.initialize()
 assert.equal(state.editingId,'editing-post');assert.equal(state.form.contactName,'帖子联系人');assert.equal(state.phone,'13800138000')
})

test('phone and WeChat can each be used alone or together; empty and malformed contacts are blocked', () => {
 const {state}=composer()
 state.$refs={contactSheet:{open(){},close(){}}}
 state.form.title='测试标题'; state.form.intro='项目内容'
 for(const [phone,wechat,valid] of [['','',false],['','wx_2026',true],['13900001111','',true],['13900001111','wx_2026',true],['123','wx_2026',false],['13900001111','bad id',false],['','x'.repeat(65),false]]) {
  state.contactDraft={name:'工友',phone,wechat};state.saveContact()
  assert.equal(!state.contactError,valid,JSON.stringify({phone,wechat}))
  if(valid) {assert.equal(state.form.contactPhone,phone);assert.equal(state.form.contactWechat,wechat);assert.equal(state.validate(),'')}
 }
})

test('WeChat-only profile and post stay phone-free when initialized or edited', async () => {
 const {state}=composer({loadContent:async()=>{},api:{getUserProfile:async()=>({data:{nickname:'工友',wechat:'profile_wx'}}),getJobDetail:async()=>({data:{isOwner:true,contentFormat:'post',intro:'招工',contactName:'王',contactPhone:'',contactWechat:'post_wx'}})}})
 await state.initialize()
 assert.equal(state.phone,'');assert.equal(state.form.contactWechat,'profile_wx');assert.equal(state.contactValid,true)
 state.jobId='existing';await state.initialize()
 assert.equal(state.phone,'');assert.equal(state.form.contactWechat,'post_wx');assert.equal(state.contactValid,true)
})

test('only unlocked contacts can call or copy, with WeChat-only primary action copying the ID', () => {
 const calls=[]
 const c=component('pages/jobDetail/jobDetail.vue',{ShareSheet:{},JobShareCover:{},PostImages:{},labelFor,salaryText(){},timeAgo(){},uni:{makePhoneCall:o=>calls.push(['call',o.phoneNumber]),setClipboardData:o=>calls.push(['copy',o.data])}})
 const state={job:{contactPhone:'',contactWechat:'wx_test',contactUnlocked:false},unlock(){calls.push(['unlock'])}}
 for(const key of ['contact','callPhone','copyWechat'])state[key]=c.methods[key].bind(state)
 state.copyWechat();state.callPhone();assert.equal(calls.length,0)
 state.contact();assert.equal(calls[0][0],'unlock')
 state.job.contactUnlocked=true;state.contact();assert.deepEqual(calls[1],['copy','wx_test'])
 state.job.contactPhone='13900001111';state.contact();assert.deepEqual(calls[2],['call','13900001111'])
 state.copyWechat();assert.deepEqual(calls[3],['copy','wx_test'])
})

test('administrator edits send the loaded version and return to that post after review submission', async () => {
 let payload, destination
 let job = { canManage: true, isOwner: false, version: 12, contentFormat: 'post', title: '原标题', intro: '原内容', contactName: '张', contactPhone: '13900001111' }
 const {state} = composer({api:{ getJobDetail:async()=>({data:job}),updateJob:async(id,data)=>{payload=data} },uni:{showModal:o=>o.complete(),navigateTo:o=>{destination=o.url}}})
 await state.loadJob('other-post');state.editingId='other-post';state.form.intro='补充后的正文'
 await state.submit()
 assert.equal(payload.expectedVersion,12)
 assert.equal(destination,'/pages/jobDetail/jobDetail?id=other-post')
 job={...job,canManage:false}
 await assert.rejects(state.loadJob('other-post'),/无权编辑/)
})

test('free contact viewing skips payment confirmation but paid viewing requires it', () => {
 let requests=0,modal,loggedIn=true
 const c=component('pages/jobDetail/jobDetail.vue',{ShareSheet:{},JobShareCover:{},PostImages:{},salaryText(){},timeAgo(){},labelFor,requireLogin:()=>loggedIn,uni:{showModal:o=>{modal=o}}})
 const state={job:{contactFree:true,unlockCost:0},doUnlock(){requests++}}
 c.methods.unlock.call(state);assert.equal(requests,1);assert.equal(modal,undefined)
 loggedIn=false;c.methods.unlock.call(state);assert.equal(requests,1)
 loggedIn=true;state.job={contactFree:false,unlockCost:5}
 c.methods.unlock.call(state);assert.equal(requests,1);assert.match(modal.content,/5 积分/)
 modal.success({confirm:false});assert.equal(requests,1)
 modal.success({confirm:true});assert.equal(requests,2)
})

test('direct post entry waits for session resolution so administrator and owner rights are loaded', () => {
 const session={authReady:false};let loads=0
 const c=component('pages/jobDetail/jobDetail.vue',{ShareSheet:{},JobShareCover:{},PostImages:{},salaryText(){},timeAgo(){},labelFor,session,setPageShareEnabled(){},loadContent:()=>Promise.resolve()})
 const state={timelinePreview:false,jobId:'',load(){loads++}}
 c.onLoad.call(state,{id:'post'});assert.equal(loads,0)
 session.authReady=true;c.watch['session.authReady'].call(state,true);assert.equal(loads,1)
 c.onLoad.call({...state,timelinePreview:true},{id:'post'});assert.equal(loads,2)
})
