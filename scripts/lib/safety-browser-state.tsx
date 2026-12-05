// Test-only context boundaries. Never imported by production.
import React,{createContext,useContext,useState,useMemo,useCallback} from 'react';
const user={id:'11111111-1111-4111-8111-111111111111'},a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const noop=()=>{};const plan={ownerId:user.id,tier:'premium',loaded:true,accessRevision:'synthetic',has:()=>false,counter:null,refresh:async()=>{},verificationError:false,checking:false};
export const useFixtureAuth=()=>({user});
export const useFixturePlan=()=>plan;
export const useFixturePaywall=()=>({openPaywall:noop});
export const useFixtureVoice=()=>({voice:{kind:'hidden'},dictation:{useCloud:()=>false},paused:false,status:null,speech:{kind:'idle'},player:{stop:noop},refresh:noop});
export const useFixtureDictation=()=>({snapshot:{phase:'idle',supported:false,errorCode:null},clearError:noop,stop:noop,packageCached:false,consentRemembered:false});
const Context=createContext<Record<string,unknown>|null>(null);
export const useFixtureApp=()=>{const value=useContext(Context);if(!value)throw Error('fixture provider missing');return value;};
export function FixtureProvider({children}:{children:React.ReactNode}){
 const [screen,setScreen]=useState('chat'),[id,setId]=useState(localStorage.getItem('safety-ui-chat')||a),[messages,setMessages]=useState([]);
 const conversation=useMemo(()=>({id,user_id:user.id,title:id===a?'Тестовая беседа A':'Тестовая беседа B',created_at:new Date().toISOString(),is_active:true}),[id]);
 const navigateTo=useCallback((next:string)=>setScreen(next),[]);
 const value=useMemo(()=>({currentConversation:conversation,currentScreen:screen,messages,setMessages,setCurrentScreen:setScreen,navigateTo,navigateBack:()=>setScreen('main'),setCurrentConversation:noop,setNotesCaptureLaunch:noop}),[conversation,screen,messages,navigateTo]);
 const open=(next:string)=>{localStorage.setItem('safety-ui-chat',next);setMessages([]);setId(next);setScreen('chat');};
 return <Context.Provider value={value}><nav style={{position:'fixed',top:0,left:0,zIndex:9999,background:'#fff',color:'#111'}}><button onClick={()=>open(a)}>Беседа A</button> · <button onClick={()=>open(b)}>Беседа B</button> · <button onClick={()=>setScreen('main')}>Закрыть беседу</button>{screen!=='chat'&&<button onClick={()=>open(id)}>Вернуться в беседу</button>}</nav>{children}</Context.Provider>;
}
