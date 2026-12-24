package vn.unit.affordability.financial.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.financial.dto.CalculateDossierRequest;
import vn.unit.affordability.financial.dto.CalculationResultResponse;
import vn.unit.affordability.financial.service.CalculationService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/dossiers/{dossierId}/calculations")
@RequiredArgsConstructor
@Tag(name = "Calculations", description = "Tính toán 3 kịch bản (Base, Stress 1, Stress 2) và quản lý phiên bản phân tích (KAN-209)")
public class CalculationController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final CalculationService calculationService;

    @PostMapping
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Tính toán và lưu snapshot 3 kịch bản (KAN-309)")
    public ResponseEntity<ApiResponse<CalculationResultResponse>> calculate(
            @PathVariable String dossierId,
            @Valid @RequestBody(required = false) CalculateDossierRequest request,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        CalculationResultResponse response = calculationService.calculateAndSave(
                dossierId, request, resolveActorId(actorId));
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(
                        "Calculation v" + response.getAnalysisVersion() + " saved", response));
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy lịch sử các phiên bản tính toán của hồ sơ (KAN-310)")
    public ResponseEntity<ApiResponse<List<CalculationResultResponse>>> getCalculationHistory(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(calculationService.getCalculationHistory(dossierId)));
    }

    @GetMapping("/latest")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy phiên bản tính toán mới nhất của hồ sơ (KAN-310)")
    public ResponseEntity<ApiResponse<CalculationResultResponse>> getLatestCalculation(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(calculationService.getLatestCalculation(dossierId)));
    }

    @GetMapping("/{analysisVersion}")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Truy xuất kết quả tính toán theo analysis_version (KAN-310)")
    public ResponseEntity<ApiResponse<CalculationResultResponse>> getCalculationByVersion(
            @PathVariable String dossierId,
            @PathVariable Integer analysisVersion,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                calculationService.getCalculationByVersion(dossierId, analysisVersion)));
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
