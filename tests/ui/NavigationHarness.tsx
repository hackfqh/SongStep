import {mount,signal,Text,View} from "nsh";
import {Window} from "nsh/desktop";
import {ProgressBar,JumpToTime} from "../../src/progress";
import {Action} from "../../src/ui";
const position=signal(10),disabled=signal(false),source=signal("first"),problem=signal("");
const project=()=>({source:source(),duration:120,loopEnabled:true,loopStart:30,loopEnd:60});
function Harness(){return <View style={{padding:20,gap:12}}>
 <ProgressBar project={project} position={position} disabled={disabled} onSeek={t=>position.set(t)}/>
 <JumpToTime duration={()=>120} disabled={disabled} onSeek={t=>position.set(t)} onError={e=>problem.set(e)}/>
 <Text>{`Committed ${position()}`}</Text><Text>{problem()}</Text>
 <Action label="Toggle busy" onPress={()=>disabled.set(!disabled())}/>
 <Action label="Change source" onPress={()=>source.set(source()==="first"?"second":"first")}/>
 </View>}
mount(()=><Window id="navigation-test" title="Navigation Test"><Harness/></Window>);
