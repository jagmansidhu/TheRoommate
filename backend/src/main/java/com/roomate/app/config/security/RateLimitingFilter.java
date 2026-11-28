package com.roomate.app.config.security;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-client-IP rate limiting held in memory on this backend instance.
 *
 * Limits:
 *   - Auth endpoints (/user/login, /user/register, /user/verify): 5 req/min
 *   - General endpoints: 100 req/min
 *
 * Buckets idle for longer than a refill window are dropped once the map fills up, so memory stays bounded.
 */
@Component
public class RateLimitingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitingFilter.class);

    static final int AUTH_LIMIT_PER_MINUTE = 5;
    static final int GENERAL_LIMIT_PER_MINUTE = 100;
    static final int MAX_BUCKETS = 10_000;
    private static final long IDLE_EVICTION_MILLIS = Duration.ofMinutes(2).toMillis();

    private static final class BucketEntry {
        final Bucket bucket;
        volatile long lastAccessMillis;

        BucketEntry(Bucket bucket, long now) {
            this.bucket = bucket;
            this.lastAccessMillis = now;
        }
    }

    private final boolean enabled;
    private final ConcurrentHashMap<String, BucketEntry> buckets = new ConcurrentHashMap<>();

    public RateLimitingFilter(@Value("${app.rate-limit.enabled:true}") boolean enabled) {
        this.enabled = enabled;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
            throws ServletException, IOException {

        if (!enabled) {
            chain.doFilter(request, response);
            return;
        }

        boolean isAuth = isAuthEndpoint(request.getRequestURI());
        String bucketKey = (isAuth ? "auth:" : "general:") + getClientIP(request);

        if (resolveBucket(bucketKey, isAuth).tryConsume(1)) {
            chain.doFilter(request, response);
        } else {
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType("application/json");
            response.getWriter().write(
                    "{\"error\":\"Too many requests\",\"message\":\"Rate limit exceeded. Please try again later.\"}");
        }
    }

    private Bucket resolveBucket(String key, boolean isAuth) {
        long now = System.currentTimeMillis();
        BucketEntry entry = buckets.get(key);
        if (entry == null) {
            if (buckets.size() >= MAX_BUCKETS) {
                evictIdle(now);
            }
            entry = buckets.computeIfAbsent(key, k -> new BucketEntry(newBucket(isAuth), now));
        }
        entry.lastAccessMillis = now;
        return entry.bucket;
    }

    private void evictIdle(long now) {
        buckets.entrySet().removeIf(e -> now - e.getValue().lastAccessMillis > IDLE_EVICTION_MILLIS);
        if (buckets.size() >= MAX_BUCKETS) {
            log.warn("Rate limiter holds {} active clients; resetting all buckets", buckets.size());
            buckets.clear();
        }
    }

    private static Bucket newBucket(boolean isAuth) {
        int limit = isAuth ? AUTH_LIMIT_PER_MINUTE : GENERAL_LIMIT_PER_MINUTE;
        return Bucket.builder()
                .addLimit(Bandwidth.builder()
                        .capacity(limit)
                        .refillIntervally(limit, Duration.ofMinutes(1))
                        .build())
                .build();
    }

    int bucketCount() {
        return buckets.size();
    }

    private boolean isAuthEndpoint(String path) {
        return path.startsWith("/user/login") ||
                path.startsWith("/user/register") ||
                path.startsWith("/user/verify");
    }

    /** Railway's edge and the frontend nginx proxy put the original client first in X-Forwarded-For. */
    static String getClientIP(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null) {
            String first = forwarded.split(",", 2)[0].trim();
            if (!first.isEmpty()) {
                return first;
            }
        }
        return request.getRemoteAddr();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return request.getRequestURI().startsWith("/actuator");
    }
}
