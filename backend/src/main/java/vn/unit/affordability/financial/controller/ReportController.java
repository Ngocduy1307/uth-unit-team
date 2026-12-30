package vn.unit.affordability.financial.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.financial.dto.ExportedReportResult;
import vn.unit.affordability.financial.service.ReportService;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
@Tag(name = "Reports", description = "Export gói báo cáo PDF/JSON/CSV kèm SHA-256 và metadata phiên bản (KAN-383)")
public class ReportController {

    private static final Set<String> ALLOWED_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final ReportService reportService;

    @GetMapping({"/cases/{id}/report", "/dossiers/{id}/report"})
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Export gói báo cáo thẩm định (JSON / CSV / PDF) chế độ PREVIEW hoặc OFFICIAL")
    public ResponseEntity<byte[]> exportReport(
            @PathVariable String id,
            @RequestParam(defaultValue = "JSON") String format,
            @RequestParam(defaultValue = "PREVIEW") String mode,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles,
            @RequestHeader(value = "X-Bank-Id", required = false) String actorBankId) {
        String resolvedRoles = resolveActorRoles(actorRoles);
        requireAnyRole(resolvedRoles, ALLOWED_ROLES);

        ExportedReportResult result = reportService.exportReport(
                id,
                format,
                mode,
                resolveActorId(actorId),
                resolvedRoles,
                actorBankId
        );

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(result.getContentType()));
        headers.setContentDisposition(
                ContentDisposition.attachment().filename(result.getFileName(), StandardCharsets.UTF_8).build());
        headers.add("X-Report-SHA256", result.getSha256());
        headers.add("X-Policy-Version", result.getPolicyVersionCode());
        headers.add("X-Analysis-Version",
                result.getAnalysisVersion() != null ? "v" + result.getAnalysisVersion() : "N/A");

        return ResponseEntity.ok()
                .headers(headers)
                .body(result.getContent());
    }

    private String resolveActorId(String headerActorId) {
        if (headerActorId != null && !headerActorId.isBlank()) {
            return headerActorId.trim();
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            Object principal = authentication.getPrincipal();
            if (principal instanceof CustomUserDetails userDetails && userDetails.getEmployeeId() != null) {
                return userDetails.getEmployeeId();
            }
            if (authentication.getName() != null && !"anonymousUser".equals(authentication.getName())) {
                return authentication.getName();
            }
        }
        return "maker01";
    }

    private String resolveActorRoles(String headerActorRoles) {
        if (headerActorRoles != null && !headerActorRoles.isBlank()) {
            return headerActorRoles.trim();
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()) {
            String joined = authentication.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority)
                    .map(auth -> auth.startsWith("ROLE_") ? auth.substring(5) : auth)
                    .collect(Collectors.joining(","));
            if (!joined.isBlank()) {
                return joined;
            }
        }
        return "";
    }

    private void requireAnyRole(String actorRoles, Set<String> allowedRoles) {
        if (actorRoles == null || actorRoles.isBlank()) {
            throw new ForbiddenOperationException("Missing actor roles");
        }
        Set<String> normalized = Arrays.stream(actorRoles.split(","))
                .map(String::trim)
                .map(role -> role.startsWith("ROLE_") ? role.substring(5) : role)
                .map(role -> role.toUpperCase(Locale.ROOT))
                .collect(Collectors.toSet());
        if (normalized.stream().noneMatch(allowedRoles::contains)) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
    }
}
