package vn.unit.affordability.shared.shadow;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
public class ShadowTenantFilter extends OncePerRequestFilter {

    public static final String HEADER_SHADOW_MODE = "X-Shadow-Mode";
    public static final String HEADER_SHADOW_TENANT_ID = "X-Shadow-Tenant-Id";
    public static final String HEADER_BANK_ID = "X-Bank-Id";

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        String shadowHeader = request.getHeader(HEADER_SHADOW_MODE);
        Boolean explicitShadowMode = null;
        if (StringUtils.hasText(shadowHeader)) {
            if ("true".equalsIgnoreCase(shadowHeader.trim())) {
                explicitShadowMode = Boolean.TRUE;
            } else if ("false".equalsIgnoreCase(shadowHeader.trim())) {
                explicitShadowMode = Boolean.FALSE;
            }
        }

        String shadowTenantId = normalize(request.getHeader(HEADER_SHADOW_TENANT_ID));
        String bankId = normalize(request.getHeader(HEADER_BANK_ID));

        ShadowContextHolder.set(new ShadowContextHolder.ShadowContext(explicitShadowMode, shadowTenantId, bankId));
        try {
            filterChain.doFilter(request, response);
        } finally {
            ShadowContextHolder.clear();
        }
    }

    private String normalize(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }
}
