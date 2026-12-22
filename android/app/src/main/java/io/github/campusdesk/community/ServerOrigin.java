package io.github.campusdesk.community;

import java.net.URI;
import java.util.Locale;

/** Deliberately accept only a single explicit HTTPS origin, never a full request URL. */
final class ServerOrigin {
    static String normalize(String input) {
        if(input == null || input.isEmpty() || input.length()>512 || !input.equals(input.trim())) return null;
        for(int i=0;i<input.length();i++) {
            char c=input.charAt(i);
            if(c<=32 || c>=127 || c=='\\' || c=='%') return null;
        }
        try {
            URI u=new URI(input);
            if(!"https".equalsIgnoreCase(u.getScheme()) || u.isOpaque() || u.getRawUserInfo()!=null || u.getRawQuery()!=null || u.getRawFragment()!=null) return null;
            if(!"".equals(u.getRawPath()) && !"/".equals(u.getRawPath())) return null;
            String host=u.getHost(); int port=u.getPort();
            if(host==null || host.isEmpty() || host.length()>253 || port==0 || port>65535) return null;
            // Only DNS names/IPv4; do not accept ambiguous or scoped IPv6 literals.
            if(!host.matches("[A-Za-z0-9.-]+") || host.startsWith(".") || host.endsWith(".") || host.contains("..")) return null;
            String exactAuthority=host+(port<0?"":":"+port);
            if(!exactAuthority.equalsIgnoreCase(u.getRawAuthority())) return null;
            return "https://"+host.toLowerCase(Locale.ROOT)+(port<0||port==443?"":":"+port);
        }catch(Exception bad){return null;}
    }
    static String endpoint(String origin) {
        String o=normalize(origin);
        if(o==null || !o.equals(origin)) throw new IllegalArgumentException("Invalid origin");
        return o+"/api/notification-ingest";
    }
}
