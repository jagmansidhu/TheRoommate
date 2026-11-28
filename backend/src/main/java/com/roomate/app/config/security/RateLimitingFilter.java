package com.roomate.app.config.security;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.concurrent.Executor;
import java.util.concurrent.ForkJoinPool;
import java.util.regex.Pattern;

/**
 * Per-client-IP rate limiting held in memory on this backend instance.
 *
 * Limits:
 *   - Auth endpoints (/user/login, /user/register, /user/verify): 5 req/min
 *   - General endpoints: 100 req/min
 *
 * Buckets live in a size-bounded Caffeine cache and expire after two idle minutes (longer than a refill window).
 */
@Component
public class RateLimitingFilter extends OncePerRequestFilter {

    static final int AUTH_LIMIT_PER_MINUTE = 5;
    static final int GENERAL_LIMIT_PER_MINUTE = 100;
    static final int MAX_BUCKETS = 10_000;
    static final Duration IDLE_EXPIRY = Duration.ofMinutes(2);

    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");
    // Must start with a hex digit or ':' and contain ':' so InetAddress parses it as an IPv6 literal, never a hostname.
    private static final Pattern IPV6 = Pattern.compile("[0-9a-fA-F:][0-9a-fA-F:.]*");

    private final boolean enabled;
    private final Cache<String, Bucket> buckets;

    @Autowired
    public RateLimitingFilter(@Value("${app.rate-limit.enabled:true}") boolean enabled) {
        this(enabled, MAX_BUCKETS, Ticker.systemTicker(), ForkJoinPool.commonPool());
    }

    RateLimitingFilter(boolean enabled, int maxBuckets, Ticker ticker, Executor executor) {
        this.enabled = enabled;
        this.buckets = Caffeine.newBuilder()
                .maximumSize(maxBuckets)
                .expireAfterAccess(IDLE_EXPIRY)
                .ticker(ticker)
                .executor(executor)
                .build();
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

        if (buckets.get(bucketKey, k -> newBucket(isAuth)).tryConsume(1)) {
            chain.doFilter(request, response);
        } else {
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType("application/json");
            response.getWriter().write(
                    "{\"error\":\"Too many requests\",\"message\":\"Rate limit exceeded. Please try again later.\"}");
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

    long bucketCount() {
        buckets.cleanUp();
        return buckets.estimatedSize();
    }

    private boolean isAuthEndpoint(String path) {
        return path.startsWith("/user/login") ||
                path.startsWith("/user/register") ||
                path.startsWith("/user/verify");
    }

    /**
     * The nearest address that is not one of our proxies. Proxies (Railway's edge, the frontend nginx) append to
     * X-Forwarded-For, so it is read from the right and only past hops on private networks. Entries further left
     * than the first public address were supplied by the client and are ignored.
     */
    static String getClientIP(HttpServletRequest request) {
        String remote = request.getRemoteAddr();
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded == null || !isTrustedProxy(remote)) {
            return remote;
        }
        String client = remote;
        String[] hops = forwarded.split(",");
        for (int i = hops.length - 1; i >= 0; i--) {
            String hop = hops[i].trim();
            if (hop.isEmpty()) {
                continue;
            }
            client = hop;
            if (!isTrustedProxy(hop)) {
                break;
            }
        }
        return client;
    }

    /** Loopback, private (RFC 1918), link-local, carrier-grade NAT (100.64.0.0/10) and IPv6 unique-local addresses. */
    static boolean isTrustedProxy(String ip) {
        if (ip == null) {
            return false;
        }
        boolean v4 = IPV4.matcher(ip).matches();
        boolean v6 = !v4 && ip.indexOf(':') >= 0 && IPV6.matcher(ip).matches();
        if (!v4 && !v6) {
            return false;
        }
        if (v4) {
            for (String octet : ip.split("\\.")) {
                if (Integer.parseInt(octet) > 255) {
                    return false;
                }
            }
        }
        InetAddress address;
        try {
            // Only IP literals reach this point, so no DNS lookup happens.
            address = InetAddress.getByName(ip);
        } catch (UnknownHostException | IllegalArgumentException e) {
            return false;
        }
        if (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress()) {
            return true;
        }
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            return (bytes[0] & 0xFF) == 100 && (bytes[1] & 0xC0) == 64;
        }
        return (bytes[0] & 0xFE) == 0xFC;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return request.getRequestURI().startsWith("/actuator");
    }
}
