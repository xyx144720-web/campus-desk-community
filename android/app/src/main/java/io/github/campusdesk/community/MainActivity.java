package io.github.campusdesk.community;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.content.ClipboardManager;
import android.content.ClipData;
import android.service.notification.NotificationListenerService;
import java.time.LocalDate;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Visible controls; all collection/sending is off until the user opts in. */
public final class MainActivity extends Activity {
    private final int INK=Color.rgb(19,35,60), MUTED=Color.rgb(88,105,130), BRAND=Color.rgb(25,103,219),
            PAPER=Color.rgb(244,247,252), LINE=Color.rgb(224,231,243), WHITE=Color.WHITE;
    private Store store;
    private LinearLayout root, list;
    private TextView connection, accessStatus, sourceStatus, pairStatus, queueTitle, droppedStatus, diagnosticText, probeStatus;
    private Switch captureToggle, autoToggle;
    private Button selectSource, sync, disconnect, clear, pairButton, probeButton;
    private EditText pairCode, serverInput;
    private boolean updating=false;
    private String lastList="";
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Runnable refreshTick=new Runnable(){public void run(){refresh();timer.postDelayed(this,1600);}};
    private int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private GradientDrawable rounded(int color,int radius,int stroke){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));
        if(stroke!=0)d.setStroke(dp(1),stroke);return d;
    }
    private TextView label(String s,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextColor(color);t.setTextSize(size);
        if(bold)t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));t.setLineSpacing(dp(3),1f);return t;
    }
    private void place(LinearLayout parent,View v,int marginTop){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(marginTop);parent.addView(v,p);
    }
    private LinearLayout card(String name,String subtitle){
        LinearLayout c=new LinearLayout(this);c.setOrientation(LinearLayout.VERTICAL);c.setPadding(dp(17),dp(16),dp(17),dp(16));
        c.setBackground(rounded(WHITE,22,LINE));place(root,c,12);place(c,label(name,19,INK,true),0);
        if(subtitle!=null)place(c,label(subtitle,14,MUTED,false),5);return c;
    }
    private Button button(String text,boolean primary,Runnable action){
        Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setTextSize(15);
        b.setTextColor(primary?WHITE:BRAND);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        b.setBackground(rounded(primary?BRAND:Color.rgb(232,241,255),14,0));b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));
        b.setPadding(dp(10),dp(5),dp(10),dp(5));b.setOnClickListener(v->action.run());return b;
    }
    private void setEnabled(Button b,boolean v){b.setEnabled(v);b.setAlpha(v?1f:.45f);}
    private Switch toggle(String title){Switch s=new Switch(this);s.setText(title);s.setTextSize(15);s.setTextColor(INK);s.setMinimumHeight(dp(52));return s;}
    static boolean hasAccess(Context c){
        ComponentName wanted=new ComponentName(c,CampusNotificationListener.class);
        if(Build.VERSION.SDK_INT>=27){
            try{return c.getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(wanted);}catch(RuntimeException ignored){}
        }
        String raw=Settings.Secure.getString(c.getContentResolver(),"enabled_notification_listeners");
        if(raw==null)return false;
        for(String v:raw.split(":")) if(wanted.equals(ComponentName.unflattenFromString(v)))return true;
        return false;
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        store=new Store(this);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(PAPER);
        scroll.setOnApplyWindowInsetsListener((v,insets)->{
            int l,t,r,b;
            if(Build.VERSION.SDK_INT>=30){android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());l=i.left;t=i.top;r=i.right;b=i.bottom;}
            else{l=insets.getSystemWindowInsetLeft();t=insets.getSystemWindowInsetTop();r=insets.getSystemWindowInsetRight();b=insets.getSystemWindowInsetBottom();}
            v.setPadding(l,t,r,b);return insets;
        });
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(18),dp(18),dp(18),dp(28));scroll.addView(root);
        setContentView(scroll);
        TextView eyebrow=label("CAMPUS DESK  ·  COMMUNITY COMPANION",11,BRAND,true);place(root,eyebrow,0);
        place(root,label("消息助手",34,INK,true),5);
        place(root,label("把重要短信变成校园台提醒，原文留在手机。",15,MUTED,false),5);
        connection=label("",15,INK,true);connection.setPadding(dp(16),dp(12),dp(16),dp(12));connection.setBackground(rounded(Color.rgb(225,238,255),16,0));place(root,connection,14);

        LinearLayout permission=card("1. 通知来源","仅处理你选定的系统短信 App 的新通知，读取权限由 Android 管理。");
        accessStatus=label("",14,MUTED,true);place(permission,accessStatus,12);
        place(permission,button("打开通知使用权设置",false,()->{
            try{startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));}
            catch(Exception ignored){toast("请在系统设置中搜索「通知使用权」。");}
        }),8);
        sourceStatus=label("",14,MUTED,false);place(permission,sourceStatus,10);
        selectSource=button("选用当前默认短信 App",false,()->{
            String src=Store.smsPackage(this);
            if(src==null){toast("未检测到默认短信 App，请先在系统设置指定。");return;}
            if(!src.equals(store.source()))SyncJob.cancel(this);
            store.selectSource(src);refresh();
        });place(permission,selectSource,8);
        captureToggle=toggle("启用本地筛选");
        captureToggle.setOnCheckedChangeListener((v,enabled)->{
            if(updating)return;
            String def=Store.smsPackage(this);
            if(enabled&&(!hasAccess(this)||def==null||!def.equals(store.source()))){toast("请先授权并明确选择短信 App。");refresh();return;}
            if(!enabled)SyncJob.cancel(this);
            store.capture(enabled);if(enabled)requestListenerConnection();refresh();
        });place(permission,captureToggle,5);

        place(permission,button("刷新通知连接",false,()->{
            if(!store.capture()||!hasAccess(this)){toast("请先授权并启用本地筛选");return;}
            requestListenerConnection();toast("已请求系统连接，等待状态变化");refresh();
        }),6);
        place(permission,label("收到短信时，请先退出短信会话界面；若 Android 没有发出通知，本助手也不能收到。",13,MUTED,false),8);
        LinearLayout pair=card("2. 配对校园台（可选）","无需服务器也可在手机本地筛选。同步时请在你自己部署的 HTTPS 校园台中生成专用配对码；没有默认服务器，不保存网页登录密码。");
        pairStatus=label("",14,MUTED,true);place(pair,pairStatus,10);
        place(pair,label("你的自建服务器地址",14,INK,true),8);
        serverInput=new EditText(this);serverInput.setSingleLine(true);serverInput.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        serverInput.setHint("https://你的校园台域名");serverInput.setTextSize(15);serverInput.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        serverInput.setPadding(dp(12),dp(8),dp(12),dp(8));serverInput.setMinHeight(dp(48));serverInput.setBackground(rounded(PAPER,12,LINE));
        serverInput.setText(store.origin());place(pair,serverInput,6);
        place(pair,label("仅填写 HTTPS 域名（可带端口），不要附加路径、参数或账号密码。只使用你信任、由你控制的服务器。",13,MUTED,false),5);
        pairCode=new EditText(this);pairCode.setSingleLine(true);pairCode.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        pairCode.setHint("粘贴配对码");pairCode.setTextSize(15);pairCode.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        pairCode.setPadding(dp(12),dp(8),dp(12),dp(8));pairCode.setMinHeight(dp(48));
        pairCode.setBackground(rounded(PAPER,12,LINE));place(pair,pairCode,8);
        pairButton=button("保存地址与配对码",true,()->{
            String origin=ServerOrigin.normalize(serverInput.getText().toString().trim());
            if(origin==null){toast("请输入有效的 HTTPS 服务器地址（无路径或账号密码）。");return;}
            String token=pairCode.getText().toString().trim();
            if(token.isEmpty()){toast("请填写该服务器生成的配对码。");return;}
            boolean changed=!store.origin().isEmpty()&&!origin.equals(store.origin());
            Runnable save=()->{
                // Snapshot requests never combine a new origin with an old token.
                SyncJob.cancel(this);
                if(!store.pair(origin,token)){toast("配对码格式不符或系统密钥库不可用。");return;}
                serverInput.setText(origin);pairCode.setText("");pairCode.clearFocus();refresh();
            };
            new AlertDialog.Builder(this).setTitle(changed?"更换服务器并重新配对？":"确认配对服务器？")
                .setMessage("配对目标：\n"+origin+"\n"+(changed?"更换时会清除之前未同步的本机队列，并关闭自动同步，防止旧记录意外发送到新服务器。请先在旧网页撤销旧配对码。":"只向此服务器发送有限分类字段。保存地址不会自动上传消息，仍需手动同步或开启自动同步。"))
                .setNegativeButton("取消",null).setPositiveButton("确认保存",(d,w)->save.run()).show();
        });place(pair,pairButton,8);
        probeButton=button("检查配对连接（不上传消息）",false,()->{SyncJob.checkPair(this);refresh();});
        place(pair,probeButton,8);probeStatus=label("",13,MUTED,false);place(pair,probeStatus,5);
        place(pair,button("打开校园台网页",false,()->{
            String origin=ServerOrigin.normalize(store.origin());
            if(origin==null){toast("还没有已保存的校园台地址。");return;}
            try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(origin+"/")));}
            catch(Exception ignored){toast("请使用浏览器打开自己的校园台。");}
        }),8);
        autoToggle=toggle("允许自动同步（默认关闭）");autoToggle.setOnCheckedChangeListener((v,enabled)->{
            if(updating)return;
            if(enabled&&(!store.capture()||!store.paired()||!hasAccess(this))){toast("请先启用筛选并配对。");refresh();return;}
            store.auto(enabled);if(enabled)SyncJob.schedule(this,false);else SyncJob.cancel(this);refresh();
        });place(pair,autoToggle,4);
        disconnect=button("断开本机配对",false,()->new AlertDialog.Builder(this).setTitle("断开本机？")
                .setMessage("删除此手机的配对码、关闭自动同步。已发送到校园台的提醒不会删除。若要让旧配对码彻底失效，请同时在校园台网页撤销。")
                .setNegativeButton("取消",null).setPositiveButton("断开",(d,w)->{store.disconnect("已断开本机；可在校园台撤销旧配对码。");SyncJob.cancel(this);refresh();}).show());
        place(pair,disconnect,4);

        LinearLayout inbox=card("3. 待同步消息","快递 / 课程 / 缴费，仅保留固定分类、时间及可识别日期。");
        queueTitle=label("",16,INK,true);place(inbox,queueTitle,9);
        list=new LinearLayout(this);list.setOrientation(LinearLayout.VERTICAL);place(inbox,list,7);
        droppedStatus=label("",13,MUTED,false);place(inbox,droppedStatus,6);
        sync=button("立即同步待办",true,()->{
            SyncJob.syncNow(this);refresh();
        });place(inbox,sync,9);
        clear=button("清空手机待同步队列",false,()->new AlertDialog.Builder(this).setTitle("清空待同步队列？")
                .setMessage("只删除手机尚未同步的记录，不会删除已发送的校园台记录。进行中的同步会停止，但已到达服务器的记录仍在。")
                .setNegativeButton("取消",null).setPositiveButton("清空",(d,w)->{store.auto(false);SyncJob.cancel(this);store.clearQueue();store.status("本机待同步队列已清空。");refresh();}).show());
        place(inbox,clear,8);
        LinearLayout diagnostics=card("4. 本地排查","以下计数和固定原因只留在手机，不包含原文、号码、取件码或配对码。");
        diagnosticText=label("",14,INK,false);place(diagnostics,diagnosticText,8);
        place(diagnostics,button("离线规则自检（不上传）",false,()->{
            NoticeClassifier.Result r=NoticeClassifier.classify("合成物流测试","测试通知：请凭取件码到服务站领取包裹。",LocalDate.now());
            toast(r!=null&&"delivery".equals(r.category)?"离线规则通过：可识别快递提醒":"离线规则检查未通过");
        }),8);
        place(diagnostics,button("复制安全排查信息",false,()->{
            ClipboardManager cm=getSystemService(ClipboardManager.class);
            if(cm!=null){cm.setPrimaryClip(ClipData.newPlainText("校园台排查",diagnosticSummary()));toast("已复制计数与状态，不含原文或密钥");}
        }),8);
        LinearLayout privacy=card("隐私与控制","通知原文不保存、不上传；验证码、认证信息、银行交易和其他普通短信不录入。");
        place(privacy,label("仅向你亲自确认、保存的 HTTPS 校园台地址发送有限字段。未申请直接读短信、通话或联系人权限；App 不回溯历史通知，仅筛选所选短信 App。可在系统设置随时撤销通知使用权。",14,MUTED,false),8);
        place(privacy,label("队列最多 100 条，未同步记录保留 7 天。按实际到达时间排序。不同手机可能限制后台运行；请以系统通知访问状态为准。",13,MUTED,false),8);
        place(root,label("校园台·社区版消息助手 1.0.0 · 自愿授权 · 最小化数据",12,MUTED,false),20);
        refresh();
    }
    @Override protected void onResume(){super.onResume();timer.removeCallbacks(refreshTick);refreshTick.run();if(store.auto())SyncJob.schedule(this,false);}
    @Override protected void onPause(){timer.removeCallbacks(refreshTick);super.onPause();}
    private void requestListenerConnection(){
        if(!hasAccess(this)||!store.capture())return;
        try{NotificationListenerService.requestRebind(new ComponentName(this,CampusNotificationListener.class));}
        catch(RuntimeException ignored){toast("请在 Android 系统通知使用权设置检查授权。");}
    }
    private String diagnosticSummary(){
        long m=store.matchedAt();
        String last=m<=0?"尚无":Instant.ofEpochMilli(m).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("MM-dd HH:mm:ss",Locale.CHINA));
        return "社区版消息助手 1.0.0\n系统通知权："+(hasAccess(this)?"已授权":"未授权")+"；监听服务："+(CampusNotificationListener.connected?"已连接":"待连接")
                +"\n筛选："+(store.capture()?"开启":"暂停")+"；自动同步："+(store.auto()?"开启":"关闭")
                +"\n系统回调 "+store.count("callback")+" · 短信源命中 "+store.count("matched")
                +"\n解析 "+store.count("parsed")+" · 规则命中 "+store.count("classified")+" · 入队 "+store.count("queued")+" · 跳过 "+store.count("filtered")
                +"\n最近短信源通知："+last+"\n最近处理："+store.reason()
                +"\n当前待同步："+store.queue().length()+"\n同步："+store.syncResult()+"\n配对检查："+store.probeResult();
    }
    private String appLabel(String pkg){
        try{return getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(pkg,0)).toString();}
        catch(PackageManager.NameNotFoundException e){return pkg;}
    }
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    private void refresh(){
        if(store==null||connection==null)return;
        updating=true;
        String def=Store.smsPackage(this), selected=store.source();boolean access=hasAccess(this), valid=def!=null&&def.equals(selected);
        if(store.capture()&&(!valid||!access)){store.capture(false);SyncJob.cancel(this);}
        accessStatus.setText(access?"✓ Android 已授权通知使用权":"未授权通知使用权（不会采集）");
        sourceStatus.setText(valid?"已选："+appLabel(def):"尚未选择"+(def!=null?" · 当前系统短信："+appLabel(def):" · 未检测到默认短信 App"));
        setEnabled(selectSource,def!=null&&!valid);
        captureToggle.setEnabled(valid&&access);captureToggle.setChecked(store.capture());
        autoToggle.setChecked(store.auto());autoToggle.setEnabled(store.paired()&&store.capture()&&valid&&access);
        pairStatus.setText(store.paired()?"✓ 已加密保存配对码 · "+(store.auto()?"自动同步已开启":"自动同步关闭")+"\n当前同步目标："+store.origin():"未配对（不会联网同步）");
        setEnabled(disconnect,store.paired());
        setEnabled(probeButton,store.paired()&&!SyncJob.probing());
        probeStatus.setText(store.probeResult());
        JSONArray q=store.queue();
        setEnabled(sync,store.paired()&&q.length()>0&&!SyncJob.manualRunning());
        setEnabled(clear,q.length()>0||store.dropped()>0);
        queueTitle.setText(q.length()+" 条等待同步");
        droppedStatus.setText(store.dropped()>0?"有 "+store.dropped()+" 条超过容量或保留期限而未录入。":"");
        connection.setText((store.capture()?"筛选已开启":"筛选已暂停")+"  ·  "+store.status());
        String fingerprint=q.toString();
        if(!fingerprint.equals(lastList)){
            lastList=fingerprint;list.removeAllViews();
            if(q.length()==0)place(list,label("暂时没有符合规则的新消息。",14,MUTED,false),4);
            for(int i=0;i<q.length();i++){
                JSONObject e=q.optJSONObject(i);if(e==null)continue;
                LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.VERTICAL);row.setPadding(dp(10),dp(8),dp(10),dp(8));
                row.setBackground(rounded(PAPER,11,0));place(list,row,6);
                place(row,label(eventTitle(e),15,INK,true),0);
                String time=Instant.ofEpochMilli(e.optLong("receivedAt")).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("MM-dd HH:mm",Locale.CHINA));
                place(row,label("收到 "+time+(e.isNull("dueDate")?"":"  ·  日期 "+e.optString("dueDate")),13,MUTED,false),3);
            }
        }
        diagnosticText.setText(diagnosticSummary());
        updating=false;
    }
    static String eventTitle(JSONObject e){
        String c=e.optString("category"),d=e.optString("detail");
        String label="general";
        if(c.equals("delivery")){
            switch(d){case "cainiao":label="菜鸟";break;case "sf":label="顺丰";break;case "jd":label="京东";break;case "yto":label="圆通";break;case "zto":label="中通";break;case "sto":label="申通";break;case "yunda":label="韵达";break;case "ems":label="邮政";break;}
            return "快递待领取"+(label.equals("general")?"":" · "+label);
        } else if(c.equals("course")){
            switch(d){case "schedule_change":label="调课/补课";break;case "assignment":label="作业";break;case "exam":label="考试";break;case "classroom":label="教室变更";break;}
            return "课程通知"+(label.equals("general")?"":" · "+label);
        } else if(c.equals("fee")){
            switch(d){case "tuition":label="学费";break;case "water":label="水费";break;case "electricity":label="电费";break;case "dorm":label="住宿费";break;case "campus_card":label="校园卡";break;}
            return "缴费提醒"+(label.equals("general")?"":" · "+label);
        }
        return "未知分类";
    }
}
