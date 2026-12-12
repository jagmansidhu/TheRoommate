package com.roomate.app.config.security;

import com.github.benmanes.caffeine.cache.Ticker;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitingFilterTest {

    private static final String PROXY = "10.0.0.1";

    private final AtomicLong nanos = new AtomicLong();
    private final Ticker ticker = nanos::get;

    private RateLimitingFilter filter(int maxBuckets) {
        return new RateLimitingFilter(true, maxBuckets, ticker, Runnable::run);
    }

    private static MockHttpServletResponse send(RateLimitingFilter filter, String path, String remoteAddr,
                                                String forwardedFor) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRemoteAddr(remoteAddr);
        if (forwardedFor != null) {
            request.addHeader("X-Forwarded-For", forwardedFor);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }

    private static MockHttpServletResponse send(RateLimitingFilter filter, String path, String forwardedFor)
            throws Exception {
        return send(filter, path, PROXY, forwardedFor);
    }

    @Test
    void authEndpointsAllowFiveRequestsPerMinute() throws Exception {
        RateLimitingFilter filter = filter(RateLimitingFilter.MAX_BUCKETS);
        for (int i = 0; i < RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            assertEquals(200, send(filter, "/user/login", null).getStatus());
        }
        MockHttpServletResponse blocked = send(filter, "/user/login", null);
        assertEquals(429, blocked.getStatus());
        assertTrue(blocked.getContentType().startsWith("application/json"));
        assertEquals("{\"error\":\"Too many requests\",\"message\":\"Rate limit exceeded. Please try again later.\"}",
                blocked.getContentAsString());

        // General endpoints use their own bucket.
        assertEquals(200, send(filter, "/api/rooms", null).getStatus());
    }

    @Test
    void spoofedLeftmostForwardedValuesDoNotBypassTheLimit() throws Exception {
        RateLimitingFilter filter = filter(RateLimitingFilter.MAX_BUCKETS);
        for (int i = 0; i < RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            assertEquals(200, send(filter, "/user/login", "198.51.100." + i + ", 203.0.113.9").getStatus());
        }
        assertEquals(429, send(filter, "/user/login", "198.51.100.77, 203.0.113.9").getStatus());
        // A different real client behind the same proxies still has its own bucket.
        assertEquals(200, send(filter, "/user/login", "198.51.100.77, 203.0.113.10").getStatus());
    }

    @Test
    void directHitsFromPublicAddressesIgnoreForwardedHeaders() throws Exception {
        RateLimitingFilter filter = filter(RateLimitingFilter.MAX_BUCKETS);
        for (int i = 0; i < RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            assertEquals(200, send(filter, "/user/register", "203.0.113.50", "198.51.100." + i).getStatus());
        }
        assertEquals(429, send(filter, "/user/register", "203.0.113.50", "198.51.100.99").getStatus());
    }

    @Test
    void clientIpSkipsTrustedProxyHopsFromTheRight() {
        assertEquals("203.0.113.5", clientIp(PROXY, "198.51.100.1, 203.0.113.5, 100.64.0.2, fd12::1"));
        assertEquals("203.0.113.5", clientIp("fd12:3456::7", " 203.0.113.5 , 192.168.1.4"));
        assertEquals("203.0.113.50", clientIp("203.0.113.50", "198.51.100.1"));
        assertEquals("10.0.0.5", clientIp("127.0.0.1", "10.0.0.5"));
        assertEquals(PROXY, clientIp(PROXY, null));
        assertEquals(PROXY, clientIp(PROXY, " , "));
        assertEquals("evil.example", clientIp(PROXY, "1.2.3.4, evil.example"));
    }

    @Test
    void onlyLiteralPrivateAddressesAreTrusted() {
        assertTrue(RateLimitingFilter.isTrustedProxy("127.0.0.1"));
        assertTrue(RateLimitingFilter.isTrustedProxy("172.16.4.2"));
        assertTrue(RateLimitingFilter.isTrustedProxy("100.127.255.1"));
        assertTrue(RateLimitingFilter.isTrustedProxy("fd00::1"));
        assertTrue(RateLimitingFilter.isTrustedProxy("::1"));
        assertFalse(RateLimitingFilter.isTrustedProxy("100.128.0.1"));
        assertFalse(RateLimitingFilter.isTrustedProxy("203.0.113.5"));
        assertFalse(RateLimitingFilter.isTrustedProxy("2001:db8::1"));
        assertFalse(RateLimitingFilter.isTrustedProxy("999.0.0.1"));
        assertFalse(RateLimitingFilter.isTrustedProxy("localhost"));
        assertFalse(RateLimitingFilter.isTrustedProxy(".:"));
        assertFalse(RateLimitingFilter.isTrustedProxy(null));
    }

    @Test
    void idleBucketsExpire() throws Exception {
        RateLimitingFilter filter = filter(RateLimitingFilter.MAX_BUCKETS);
        for (int i = 0; i <= RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            send(filter, "/user/login", "203.0.113.9");
        }
        assertEquals(1, filter.bucketCount());

        nanos.addAndGet(RateLimitingFilter.IDLE_EXPIRY.plus(Duration.ofSeconds(1)).toNanos());
        assertEquals(0, filter.bucketCount());
    }

    @Test
    void capEvictsWithoutResettingAnActivelyThrottledClient() throws Exception {
        int cap = 50;
        RateLimitingFilter filter = filter(cap);
        String attacker = "203.0.113.9";
        for (int i = 0; i < RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            send(filter, "/user/login", attacker);
        }
        assertEquals(429, send(filter, "/user/login", attacker).getStatus());

        for (int i = 0; i < 4 * cap; i++) {
            send(filter, "/user/login", "198.51.100." + i);
            assertEquals(429, send(filter, "/user/login", attacker).getStatus());
        }
        assertTrue(filter.bucketCount() <= cap);
    }

    @Test
    void actuatorEndpointsAreNotLimited() throws Exception {
        RateLimitingFilter filter = filter(RateLimitingFilter.MAX_BUCKETS);
        for (int i = 0; i < 20; i++) {
            assertEquals(200, send(filter, "/actuator/health", null).getStatus());
        }
        assertEquals(0, filter.bucketCount());
    }

    @Test
    void disabledFilterLetsEverythingThrough() throws Exception {
        RateLimitingFilter filter = new RateLimitingFilter(false, RateLimitingFilter.MAX_BUCKETS, ticker, Runnable::run);
        for (int i = 0; i < 20; i++) {
            assertEquals(200, send(filter, "/user/login", null).getStatus());
        }
        assertEquals(0, filter.bucketCount());
    }

    private static String clientIp(String remoteAddr, String forwardedFor) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr(remoteAddr);
        if (forwardedFor != null) {
            request.addHeader("X-Forwarded-For", forwardedFor);
        }
        return RateLimitingFilter.getClientIP(request);
    }
}
