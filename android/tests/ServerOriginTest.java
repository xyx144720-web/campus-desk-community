package io.github.campusdesk.community;

public final class ServerOriginTest {
    private static int checked;
    private static void expect(String in,String out) {
        String actual=ServerOrigin.normalize(in);
        if(out==null?actual!=null:!out.equals(actual)) throw new AssertionError("Origin test "+checked);
        checked++;
    }
    public static void main(String[] args) {
        expect("https://example.com","https://example.com");
        expect("HTTPS://EXAMPLE.COM/","https://example.com");
        expect("https://example.com:443","https://example.com");
        expect("https://example.com:8443/","https://example.com:8443");
        expect("https://192.0.2.1","https://192.0.2.1");
        for(String bad:new String[]{null,"", "http://example.com","example.com","https://example.com/app","https://example.com?x=1","https://example.com#x","https://name:password@example.com","https://example.com@else.example","https://example.com\\@else.example","https://example.com%40else.example"," https://example.com","https://example.com ","https://example.com:0","https://example.com:65536","https://example.com:02443","https://example.com:","https://example.com//","https://.example.com","https://example.com.","https://a..example.com","https://[::1]","https:///example.com","https:example.com","https://例子.example"}) expect(bad,null);
        if(!ServerOrigin.endpoint("https://test.example").equals("https://test.example/api/notification-ingest")) throw new AssertionError("path");
        try{ServerOrigin.endpoint("http://test.example");throw new AssertionError("scheme");}catch(IllegalArgumentException expected){}
        System.out.println("Server origin: "+(checked+2)+" checks passed");
    }
}
