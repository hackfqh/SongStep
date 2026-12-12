import {expect,test} from "nsh/test";
import {RapAudio} from "rap-audio";
test("native package probe resolves all model environments and exercises analysis",async()=>{
 const data=JSON.parse(await RapAudio.request("packageProbe","{}"));
 expect(data.ok).toBe(true);expect(data.runtimes.length).toBe(3);expect(data.fastBpm).toBeGreaterThan(0);expect(data.modelBpm).toBeGreaterThan(0);
});
