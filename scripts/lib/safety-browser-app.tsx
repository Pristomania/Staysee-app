// Test-only providers around the ACTUAL ChatScreen. No production import uses this.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {ChatScreen} from '../../src/components/screens/ChatScreen';
import {ThemeProvider} from '../../src/context/ThemeContext';
import {ConversationLeaseProvider} from '../../src/context/ConversationLeaseContext';
import {supabase} from '../../src/lib/supabase';
import {FixtureProvider,useFixtureApp} from './safety-browser-state';
import '../../src/index.css';
const user={id:'11111111-1111-4111-8111-111111111111'},a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function Fixture(){const {currentScreen}=useFixtureApp();return currentScreen==='chat'?<ChatScreen/>:null;}
const jwtPart=(value:unknown)=>btoa(JSON.stringify(value)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const token=jwtPart({alg:'HS256',typ:'JWT'})+'.'+jwtPart({sub:user.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.'+jwtPart('synthetic-signature');
const session=await supabase.auth.setSession({access_token:token,refresh_token:'synthetic-local-only'});
if(session.error)throw new Error('synthetic session failed: '+session.error.message);
for(const id of[a,b])localStorage.setItem('staysee-privacy-notice-accepted:'+id,'1');
createRoot(document.getElementById('root')!).render(<FixtureProvider><ThemeProvider><ConversationLeaseProvider><Fixture/></ConversationLeaseProvider></ThemeProvider></FixtureProvider>);
