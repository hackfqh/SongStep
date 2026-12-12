import {expect,test} from "nsh/test";
import {filePathFromUri} from "./platform";
test("dropped file URLs decode Windows drive, UNC and Mac paths",()=>{
 expect(filePathFromUri("file:///C:/Music/%E4%B8%AD%E6%96%87%20song.ncm",true)).toBe("C:/Music/中文 song.ncm");
 expect(filePathFromUri("file://server/share/a%20b.wav",true)).toBe("//server/share/a b.wav");
 expect(filePathFromUri("file:///Users/test/a%20b.wav",false)).toBe("/Users/test/a b.wav");
 expect(filePathFromUri("file://localhost/C:/Music/a.wav",true)).toBe("C:/Music/a.wav");
 expect(filePathFromUri("https://example.com/song.wav",true)).toBe(null);
 expect(filePathFromUri("file:///bad%ZZ",true)).toBe(null);
});
import {fileUriFromPath} from "../tests/support/platform";
test("native Windows paths including extended UNC produce valid drop URLs",()=>{
 expect(fileUriFromPath("C:\\Music\\中文 song.wav")).toBe("file:///C:/Music/%E4%B8%AD%E6%96%87%20song.wav");
 expect(fileUriFromPath("\\\\?\\C:\\Music\\a.wav")).toBe("file:///C:/Music/a.wav");
 expect(fileUriFromPath("\\\\?\\UNC\\server\\share\\a.wav")).toBe("file://server/share/a.wav");
 expect(fileUriFromPath("/Users/test/a b.wav")).toBe("file:///Users/test/a%20b.wav");
});
