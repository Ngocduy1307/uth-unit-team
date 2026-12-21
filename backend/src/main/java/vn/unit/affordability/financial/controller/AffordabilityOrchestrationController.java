package vn.unit.affordability.financial.controller;

import vn.unit.affordability.financial.service.AffordabilityCalculationOrchestrator;
import vn.unit.affordability.financial.dto.FullAffordabilityEvaluationRequest;
import vn.unit.affordability.financial.dto.VersionedCalculationSnapshot;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.dto.ApiResponse;

import java.util.List;

@RestController
@RequestMapping("/api/v1/financial/v2")
@RequiredArgsConstructor
@Tag(name = "Financial Calculation Orchestration", description = "Deterministic monthly calculation, data hash, policy freeze and reopen recalculation (KAN-221)")
public class AffordabilityOrchestrationController {

    private final AffordabilityCalculationOrchestrator orchestrator;

    @PostMapping("/dossiers/{dossierId}/evaluate")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Chạy pipeline tính toán đầy đủ (Income Ledger + Validator + Calculation Engine + Data Hash)")
    public ResponseEntity<ApiResponse<VersionedCalculationSnapshot>> evaluate(
            @PathVariable String dossierId,
            @RequestBody FullAffordabilityEvaluationRequest request) {
        FullAffordabilityEvaluationRequest bound = request.toBuilder().dossierId(dossierId).build();
        VersionedCalculationSnapshot snapshot = orchestrator.evaluateAndVersion(bound);
        HttpStatus status = snapshot.isReplayedFromCache() ? HttpStatus.OK : HttpStatus.CREATED;
        return ResponseEntity.status(status)
                .body(ApiResponse.success("Affordability evaluated (v" + snapshot.getAnalysisVersion() + ")", snapshot));
    }

    @PostMapping("/dossiers/{dossierId}/submit-freeze")
    @PreAuthorize("hasAnyRole('MAKER', 'ADMIN')")
    @Operation(summary = "Đóng băng tham số chính sách (policy_version) tại thời điểm Maker submit (KAN-365)")
    public ResponseEntity<ApiResponse<VersionedCalculationSnapshot>> freezeOnMakerSubmit(
            @PathVariable String dossierId,
            @RequestParam String makerId) {
        VersionedCalculationSnapshot frozen = orchestrator.freezePolicyOnMakerSubmit(dossierId, makerId);
        return ResponseEntity.ok(ApiResponse.success(
                "Policy version " + frozen.getPolicyVersion() + " frozen for analysis v" + frozen.getAnalysisVersion(),
                frozen));
    }

    @PostMapping("/dossiers/{dossierId}/reopen-recalculate")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Mở lại hồ sơ (Reopen), đánh dấu bản cũ SUPERSEDED và tự động tái tính toán phiên bản mới (KAN-363)")
    public ResponseEntity<ApiResponse<VersionedCalculationSnapshot>> reopenAndRecalculate(
            @PathVariable String dossierId,
            @RequestParam String actorId,
            @RequestParam String reason,
            @RequestBody FullAffordabilityEvaluationRequest updatedRequest) {
        VersionedCalculationSnapshot next = orchestrator.reopenAndRecalculate(
                dossierId, updatedRequest, actorId, reason);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(
                        "Reopened and recalculated as analysis v" + next.getAnalysisVersion(), next));
    }

    @GetMapping("/dossiers/{dossierId}/versions")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy lịch sử toàn bộ phiên bản tính toán và dấu vân tay dữ liệu của hồ sơ")
    public ResponseEntity<ApiResponse<List<VersionedCalculationSnapshot>>> getVersionHistory(
            @PathVariable String dossierId) {
        return ResponseEntity.ok(ApiResponse.success(orchestrator.getVersionHistory(dossierId)));
    }

    @GetMapping("/dossiers/{dossierId}/versions/latest")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Lấy phiên bản tính toán mới nhất của hồ sơ")
    public ResponseEntity<ApiResponse<VersionedCalculationSnapshot>> getLatestVersion(
            @PathVariable String dossierId) {
        return ResponseEntity.ok(ApiResponse.success(orchestrator.getLatestVersion(dossierId)));
    }
}
