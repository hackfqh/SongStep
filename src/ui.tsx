import { Text, View } from "nsh";
import { colors as c } from "./model";

export function Action(props: { label: string; accessibilityLabel?:string; testID?:string; onPress: () => void; primary?: boolean; active?: boolean; disabled?: boolean; small?: boolean }) {
  return <View role="button" testID={props.testID} accessibilityLabel={props.accessibilityLabel||props.label} disabled={props.disabled} onPress={props.onPress}
    activeStyle={{ opacity: 0.65 }} hoverStyle={{ opacity: 0.85 }}
    style={{ paddingHorizontal: props.small ? 10 : 16, paddingVertical: props.small ? 8 : 11,
      borderRadius: 8, backgroundColor: props.primary ? c.green : props.active ? "#34452c" : c.elevated,
      opacity: props.disabled ? 0.4 : 1, borderWidth: 1, borderColor: props.active ? "#6d8951" : "transparent",
      alignItems: "center", justifyContent: "center" }}>
    <Text style={{ fontSize: props.small ? 12 : 13, fontWeight: "600", color: props.primary ? "#182014" : props.active ? c.green : c.text }}>{props.label}</Text>
  </View>;
}
export function Toggle(props: { label: string; checked: boolean; onPress: () => void; disabled?: boolean }) {
  return <View role="checkbox" accessibilityLabel={props.label} accessibilityState={{ checked: props.checked }} disabled={props.disabled}
    onPress={props.onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, opacity: props.disabled ? 0.4 : 1 }}>
    <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: props.checked ? c.green : c.muted,
      backgroundColor: props.checked ? c.green : "transparent", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: c.bg, fontSize: 12 }}>{props.checked ? "✓" : ""}</Text>
    </View>
    <Text style={{ color: c.text, fontSize: 13 }}>{props.label}</Text>
  </View>;
}
