package com.roomate.app.config.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RateLimitingFilterTest {

    private static MockHttpServletResponse send(RateLimitingFilter filter, String path, String forwardedFor) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRemoteAddr("10.0.0.1");
        if (forwardedFor != null) {
            request.addHeader("X-Forwarded-For", forwardedFor);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }

    @Test
    void authEndpointsAllowFiveRequestsPerMinute() throws Exception {
        RateLimitingFilter filter = new RateLimitingFilter(true);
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
    void bucketsAreKeyedByFirstForwardedIp() throws Exception {
        RateLimitingFilter filter = new RateLimitingFilter(true);
        for (int i = 0; i < RateLimitingFilter.AUTH_LIMIT_PER_MINUTE; i++) {
            assertEquals(200, send(filter, "/user/register", "203.0.113.5, 10.0.0.9").getStatus());
        }
        assertEquals(429, send(filter, "/user/register", "203.0.113.5").getStatus());
        assertEquals(200, send(filter, "/user/register", " 198.51.100.7 , 10.0.0.9").getStatus());
        assertEquals(200, send(filter, "/user/register", null).getStatus());
    }

    @Test
    void clientIpFallsBackToRemoteAddress() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.1");
        assertEquals("192.0.2.1", RateLimitingFilter.getClientIP(request));
        request.addHeader("X-Forwarded-For", "  ");
        assertEquals("192.0.2.1", RateLimitingFilter.getClientIP(request));
    }

    @Test
    void actuatorEndpointsAreNotLimited() throws Exception {
        RateLimitingFilter filter = new RateLimitingFilter(true);
        for (int i = 0; i < 20; i++) {
            assertEquals(200, send(filter, "/actuator/health", null).getStatus());
        }
        assertEquals(0, filter.bucketCount());
    }

    @Test
    void disabledFilterLetsEverythingThrough() throws Exception {
        RateLimitingFilter filter = new RateLimitingFilter(false);
        for (int i = 0; i < 20; i++) {
            assertEquals(200, send(filter, "/user/login", null).getStatus());
        }
        assertEquals(0, filter.bucketCount());
    }
}
