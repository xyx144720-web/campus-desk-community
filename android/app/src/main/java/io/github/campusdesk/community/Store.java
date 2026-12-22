package io.github.campusdesk.community;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Telephony;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

/** Private local store: configuration, opaque IDs, fixed category/detail/date only, encrypted token. */
final class Store {
    private static final Object LOCK=new Object();
    private static final String ALIAS="campus-notify-pair-v1";
    private static final long MAX_AGE=7L*24*60*60*1000;
    private final SharedPreferences p;
    Store(Context c){ p=c.getApplicationContext().getSharedPreferences("campus_notify_v1",Context.MODE_PRIVATE); }

    static String smsPackage(Context c) {
        try { return Telephony.Sms.getDefaultSmsPackage(c); }
        catch(RuntimeException e){return null;}
    }
    String source(){return p.getString("source","");}
    boolean capture(){return p.getBoolean("capture",false);}
    boolean auto(){return p.getBoolean("auto",false);}
    String origin(){return p.getString("server_origin","");}
    boolean paired(){return p.contains("encrypted_token")&&ServerOrigin.normalize(origin())!=null;}
    int generation(){return p.getInt("generation",0);}
    String status(){return p.getString("status","尚未同步");}
    int dropped(){return p.getInt("dropped",0);}
    void status(String v){p.edit().putString("status",v).apply();}
    // Local-only diagnostic counters: fixed stage names/reasons and timestamps, no notification identifiers or text.
    private void increment(SharedPreferences.Editor e,String k){e.putInt(k,Math.min(9999999,p.getInt(k,0)+1));}
    void listenerState(boolean connected){synchronized(LOCK){
        p.edit().putLong(connected?"diag_connected_at":"diag_disconnected_at",System.currentTimeMillis()).apply();
    }}
    void callback(){synchronized(LOCK){
        SharedPreferences.Editor e=p.edit();increment(e,"diag_callback");e.putLong("diag_callback_at",System.currentTimeMillis()).apply();
    }}
    void stage(String key,String fixedReason){synchronized(LOCK){
        if(!key.equals("matched")&&!key.equals("parsed")&&!key.equals("classified")&&!key.equals("queued"))return;
        SharedPreferences.Editor e=p.edit();increment(e,"diag_"+key);e.putString("diag_reason",fixedReason);
        if(key.equals("matched"))e.putLong("diag_matched_at",System.currentTimeMillis());
        e.apply();
    }}
    void drop(String fixedReason){synchronized(LOCK){
        SharedPreferences.Editor e=p.edit();increment(e,"diag_filtered");e.putString("diag_reason",fixedReason).apply();
    }}
    int count(String key){return p.getInt("diag_"+key,0);}
    long matchedAt(){return p.getLong("diag_matched_at",0);}
    String reason(){return p.getString("diag_reason","尚无所选短信应用通知");}
    String syncResult(){return p.getString("diag_sync","尚未发送");}
    String probeResult(){return p.getString("diag_probe","未检查；仅在点击按钮时发送空请求");}
    void syncResult(int g,String fixedReason){synchronized(LOCK){if(generation()==g)p.edit().putString("diag_sync",fixedReason).apply();}}
    void probeResult(int g,String fixedReason){synchronized(LOCK){if(generation()==g)p.edit().putString("diag_probe",fixedReason).apply();}}

    void selectSource(String s){synchronized(LOCK){p.edit().putString("source",s==null?"":s).putBoolean("capture",false).putBoolean("auto",false).commit();}}
    void capture(boolean v){synchronized(LOCK){
        SharedPreferences.Editor e=p.edit().putBoolean("capture",v);
        if(!v)e.putBoolean("auto",false);
        e.commit();
    }}
    void auto(boolean v){synchronized(LOCK){p.edit().putBoolean("auto",v && paired() && capture()).commit();}}
    void clearQueue(){synchronized(LOCK){p.edit().remove("queue").putInt("dropped",0).commit();}}
    private static JSONArray array(String s){ try{return new JSONArray(s);}catch(JSONException e){return new JSONArray();}}
    private JSONArray pruneQueueLocked(){
        JSONArray in=array(p.getString("queue","[]")), out=new JSONArray(); long now=System.currentTimeMillis();
        int expired=0;
        for(int i=0;i<in.length();i++){
            JSONObject obj=in.optJSONObject(i);
            if(obj==null)continue;
            long received=obj.optLong("receivedAt",0);
            if(received>=now-MAX_AGE && received<=now+300000L)out.put(obj); else expired++;
        }
        if(expired>0)p.edit().putString("queue",out.toString()).putInt("dropped",dropped()+expired).commit();
        return out;
    }
    JSONArray queue(){synchronized(LOCK){return pruneQueueLocked();}}
    JSONArray batch(){synchronized(LOCK){JSONArray q=pruneQueueLocked(),out=new JSONArray();for(int i=0;i<q.length()&&i<20;i++)out.put(q.optJSONObject(i));return out;}}
    void acknowledge(JSONArray batch,int generation){synchronized(LOCK){
        if(generation()!=generation)return;
        Set<String> ids=new HashSet<>();
        for(int i=0;i<batch.length();i++)ids.add(batch.optJSONObject(i).optString("id"));
        JSONArray q=pruneQueueLocked(), out=new JSONArray();
        for(int i=0;i<q.length();i++){JSONObject o=q.optJSONObject(i);if(!ids.contains(o.optString("id")))out.put(o);}
        p.edit().putString("queue",out.toString()).commit();
    }}
    private byte[] identityKey(){
        String enc=p.getString("identity_key",null);
        if(enc!=null)return Base64.decode(enc,Base64.NO_WRAP);
        byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);
        p.edit().putString("identity_key",Base64.encodeToString(bytes,Base64.NO_WRAP)).commit();return bytes;
    }
    private String eventId(String key,long time,String category) throws Exception {
        Mac mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(identityKey(),"HmacSHA256"));
        byte[] bytes=mac.doFinal((key+"\n"+time+"\n"+category).getBytes(StandardCharsets.UTF_8));
        // Opaque per-install stable UUIDv4 over notification metadata; no content/sender saved.
        bytes[6]=(byte)((bytes[6]&0x0f)|0x40);bytes[8]=(byte)((bytes[8]&0x3f)|0x80);
        ByteBuffer b=ByteBuffer.wrap(bytes);return new UUID(b.getLong(),b.getLong()).toString();
    }
    boolean captureEvent(String metadataKey,long sourceTime,NoticeClassifier.Result r,long receivedAt){
        synchronized(LOCK){
            if(!capture())return false;
            try {
                String id=eventId(metadataKey,sourceTime,r.category);
                JSONArray seen=array(p.getString("seen","[]")), retained=new JSONArray();
                long now=System.currentTimeMillis();
                boolean duplicate=false;
                for(int i=0;i<seen.length();i++){
                    JSONObject item=seen.optJSONObject(i);
                    if(item==null||item.optLong("at",0)<now-MAX_AGE)continue;
                    if(id.equals(item.optString("id")))duplicate=true;
                    if(retained.length()<511)retained.put(item);
                }
                if(duplicate)return false;
                // Most recent ID first, preserve up to 512 seen IDs even if event was already sent.
                JSONArray nextSeen=new JSONArray().put(new JSONObject().put("id",id).put("at",now));
                for(int i=0;i<retained.length();i++)nextSeen.put(retained.optJSONObject(i));
                JSONArray queue=pruneQueueLocked();
                // Preserve old events; overflow is clearly visible in UI rather than silent.
                if(queue.length()>=100){p.edit().putString("seen",nextSeen.toString()).putInt("dropped",dropped()+1).commit();return false;}
                JSONObject e=new JSONObject().put("id",id).put("category",r.category)
                        .put("detail",r.detail).put("receivedAt",receivedAt)
                        .put("dueDate",r.dueDate==null?JSONObject.NULL:r.dueDate);
                queue.put(e);
                return p.edit().putString("queue",queue.toString()).putString("seen",nextSeen.toString()).commit();
            }catch(Exception ignored){return false;}
        }
    }
    private SecretKey key(boolean create) throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        if(!create)return null;
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }
    boolean pair(String endpointOrigin,String token){synchronized(LOCK){
        String normalized=ServerOrigin.normalize(endpointOrigin);
        if(normalized==null||token==null||!token.matches("[A-Za-z0-9._~-]{32,256}"))return false;
        try {
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key(true));
            cipher.updateAAD(normalized.getBytes(StandardCharsets.US_ASCII));
            byte[] value=cipher.doFinal(token.getBytes(StandardCharsets.US_ASCII));
            SharedPreferences.Editor edit=p.edit().putString("server_origin",normalized);
            if(!origin().isEmpty()&&!origin().equals(normalized))edit.remove("queue").remove("seen").putInt("dropped",0);
            return edit.putString("encrypted_token",Base64.encodeToString(value,Base64.NO_WRAP))
                    .putString("token_iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP))
                    .putInt("generation",generation()+1).putBoolean("auto",false)
                    .putString("status","配对码已保存在手机；点击检查验证连接")
                    .putString("diag_probe","未检查；仅在点击按钮时发送空请求").putString("diag_sync","尚未发送").commit();
        }catch(Exception e){return false;}
    }}
    static final class Pairing {
        final String origin, token; final int generation;
        Pairing(String origin,String token,int generation){this.origin=origin;this.token=token;this.generation=generation;}
    }
    /** Snapshot all credentials atomically. A later origin change cannot redirect in-flight tokens. */
    Pairing pairing(){synchronized(LOCK){
        if(!paired())return null;
        try {
            SecretKey k=key(false);if(k==null)return null;
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,k,new GCMParameterSpec(128,Base64.decode(p.getString("token_iv",""),Base64.NO_WRAP)));
            String o=origin();
            cipher.updateAAD(o.getBytes(StandardCharsets.US_ASCII));
            byte[] raw=cipher.doFinal(Base64.decode(p.getString("encrypted_token",""),Base64.NO_WRAP));
            String t=new String(raw,StandardCharsets.US_ASCII);java.util.Arrays.fill(raw,(byte)0);
            return new Pairing(o,t,generation());
        }catch(Exception ignored){return null;}
    }}
    void disconnect(String reason){synchronized(LOCK){
        p.edit().remove("encrypted_token").remove("token_iv").putBoolean("auto",false)
                .putString("diag_probe","本机已断开配对")
                .putInt("generation",generation()+1).putString("status",reason).commit();
        try {KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);ks.deleteEntry(ALIAS);}catch(Exception ignored){}
    }}
    void rejectPair(int g){synchronized(LOCK){if(generation()==g)disconnect("配对失效或已撤销，请到校园台重新配对。");}}
}
