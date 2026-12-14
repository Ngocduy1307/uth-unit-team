package vn.unit.affordability.dossier.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.unit.affordability.dossier.dto.DossierDocumentResponse;
import vn.unit.affordability.dossier.service.DossierDocumentService;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/dossiers/{dossierId}/documents")
@RequiredArgsConstructor
@Tag(name = "Dossier Documents", description = "Upload và truy xuất tài liệu đính kèm của hồ sơ")
public class DossierDocumentController {

    private static final Set<String> WRITE_ROLES = Set.of("MAKER", "ADMIN");
    private static final Set<String> READ_ROLES = Set.of("MAKER", "CHECKER", "ADMIN");

    private final DossierDocumentService dossierDocumentService;

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Upload tài liệu đính kèm cho hồ sơ")
    public ResponseEntity<ApiResponse<DossierDocumentResponse>> uploadDocument(
            @PathVariable String dossierId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "OTHER") String documentType,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        DossierDocumentResponse response = dossierDocumentService.uploadDocument(
                dossierId, file, documentType, resolveActorId(actorId));
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Document uploaded successfully", response));
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy danh sách tài liệu đã đính kèm của hồ sơ")
    public ResponseEntity<ApiResponse<List<DossierDocumentResponse>>> getDocuments(
            @PathVariable String dossierId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), READ_ROLES);
        return ResponseEntity.ok(ApiResponse.success(
                dossierDocumentService.getDocuments(dossierId)));
    }

    @DeleteMapping("/{docId}")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Xóa tài liệu đính kèm khi hồ sơ còn ở trạng thái DRAFT hoặc REJECTED")
    public ResponseEntity<ApiResponse<Void>> deleteDocument(
            @PathVariable String dossierId,
            @PathVariable String docId,
            @RequestHeader(value = "X-Actor-Id", required = false) String actorId,
            @RequestHeader(value = "X-Actor-Roles", required = false) String actorRoles) {
        requireAnyRole(resolveActorRoles(actorRoles), WRITE_ROLES);
        dossierDocumentService.deleteDocument(dossierId, docId, resolveActorId(actorId));
        return ResponseEntity.ok(ApiResponse.success("Document deleted successfully", null));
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

        boolean allowed = normalized.stream().anyMatch(allowedRoles::contains);
        if (!allowed) {
            throw new ForbiddenOperationException("Actor role does not have permission for this operation");
        }
    }
}
