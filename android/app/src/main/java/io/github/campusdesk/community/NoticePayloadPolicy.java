package io.github.campusdesk.community;

import java.text.Normalizer;
import java.util.regex.Pattern;

/** Local-only policy for standard Android notification fields. No raw data is persisted. */
final class NoticePayloadPolicy {
    private static final Pattern SUMMARY=Pattern.compile("(?s)^\\s*(?:您?有|收到|您收到)?\\s*(?:\\d+\\s*条(?:未读|新)?(?:短信|消息|信息)|\\d+\\s*个(?:会话|对话)|(?:新|未读)?(?:短信|消息|信息)|查看(?:新|未读)?(?:短信|消息|信息))\\s*[。！!：:]?\\s*$");
    static boolean blank(CharSequence s){return s==null||s.toString().trim().isEmpty();}
    private static String asString(CharSequence s){return s==null?"":s.toString().trim();}
    static boolean summary(CharSequence s){
        return blank(s)||SUMMARY.matcher(Normalizer.normalize(asString(s),Normalizer.Form.NFKC)).matches();
    }
    static boolean outgoing(CharSequence title,CharSequence body){
        String s=asString(title)+"\n"+asString(body);
        return s.contains("发送失败")||s.contains("发送中")||s.contains("未发送")||s.contains("待发送")||
                s.contains("正在发送")||s.contains("发件箱")||s.contains("已发送")||s.contains("发送成功")||
                s.contains("未能发送")||s.contains("failed to send")||s.contains("sending message");
    }
    /**
     * A non-MessagingStyle, non-group-summary notification is eligible only when it has
     * one visible message. Prefer its full BigText if the short text is just a placeholder
     * or a truncation of that same single message. Reject contradictory/multi-line variants.
     */
    static CharSequence standardText(CharSequence normal,CharSequence big,CharSequence[] lines){
        if(lines!=null && lines.length>1)return null;
        String n=asString(normal), b=asString(big);
        if(n.length()>1500||b.length()>1500)return null;
        if(n.matches("(?s).*?(?:[2-9]|[1-9]\\d+)\\s*条(?:新|未读)?(?:短信|消息|信息).*"))return null;
        if(!summary(n)){
            if(!summary(b)&&!b.equals(n)){
                // Long text may include several records. A concise, unrelated alternate is ambiguous.
                String prefix=n.endsWith("…")?n.substring(0,n.length()-1):n.endsWith("...")?n.substring(0,n.length()-3):n;
                if(!prefix.isEmpty()&&b.startsWith(prefix)&&b.indexOf('\n')<0&&b.indexOf('\r')<0)return b;
                return null;
            }
            return n;
        }
        if(!summary(b)&&b.indexOf('\n')<0&&b.indexOf('\r')<0)return b;
        if(lines!=null&&lines.length==1&&!summary(lines[0])&&asString(lines[0]).length()<=1500
                &&asString(lines[0]).indexOf('\n')<0&&asString(lines[0]).indexOf('\r')<0)return lines[0];
        return null;
    }
    /** Fresh notification delivery; allow missing optional message timestamp for known incoming records. */
    static long visibleTime(long posted,long message,long now){
        if(posted<=0||posted<now-120000L||posted>now+60000L)return -1;
        if(message<=0)return posted;
        if(message<now-900000L||message>now+60000L)return -1;
        return message;
    }
}
