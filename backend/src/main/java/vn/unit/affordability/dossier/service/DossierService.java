package vn.unit.affordability.dossier.service;

import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.dto.CheckerDecisionPayload;
import vn.unit.affordability.dossier.dto.CheckerDecisionRequest;
import vn.unit.affordability.dossier.dto.CreateDossierRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.DossierReviewDetailResponse;
import vn.unit.affordability.dossier.dto.ReopenDossierRequest;
import vn.unit.affordability.dossier.dto.ReviewHistoryItemResponse;
import vn.unit.affordability.dossier.dto.UpdateDossierStatusRequest;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.model.CalculationResult;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.service.IncomeAggregationService;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.PreconditionFailedException;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;
import vn.unit.affordability.statement.service.StatementService;
import vn.unit.affordability.workflow.service.DossierWorkflowService;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DossierService {

    private final DossierRepository dossierRepository;
    private final IncomeAggregationService incomeAggregationService;
    private final StatementService statementService;
    private final CalculationResultRepository calculationResultRepository;
    private final AuditLogRepository auditLogRepository;
    private final DossierWorkflowService dossierWorkflowService;

    @Transactional
    public DossierResponse createDossier(CreateDossierRequest request) {
        String applicationId = (request.getApplicationId() != null && !request.getApplicationId().isBlank())
                ? request.getApplicationId().trim()
                : "MANUAL-" + System.currentTimeMillis();

        if (dossierRepository.existsByApplicationId(applicationId)) {
            throw new BusinessValidationException("Application ID already exists: " + applicationId);
        }

        String bankCode = (request.getBankCode() != null && !request.getBankCode().isBlank())
                ? request.getBankCode().trim()
                : "MANUAL";

        String makerId = (request.getMakerId() != null && !request.getMakerId().isBlank())
                ? request.getMakerId().trim()
                : resolveCurrentMakerId();

        String intakeSource = (request.getIntakeSource() != null && !request.getIntakeSource().isBlank())
                ? request.getIntakeSource().trim()
                : (request.getExternalCaseId() != null && !request.getExternalCaseId().isBlank() ? "DATA_AI" : "MANUAL");

        Dossier dossier = Dossier.builder()
                .id(UUID.randomUUID().toString())
                .applicationId(applicationId)
                .applicantId(request.getApplicantId().trim())
                .applicantName(request.getApplicantName().trim())
                .bankCode(bankCode)
                .makerId(makerId)
                .loanProduct(request.getLoanProduct() != null && !request.getLoanProduct().isBlank()
                        ? request.getLoanProduct()
                        : "PERSONAL_UNSECURED")
                .requestedAmount(request.getRequestedAmount())
                .requestedTenorMonths(request.getRequestedTenorMonths())
                .proposedInterestRate(request.getProposedInterestRate() != null
                        ? request.getProposedInterestRate()
                        : new BigDecimal("8.50"))
                .monthlyDeclaredLivingExpense(request.getMonthlyDeclaredLivingExpense() != null
                        ? request.getMonthlyDeclaredLivingExpense()
                        : BigDecimal.ZERO)
                .declaredMonthlyIncome(request.getDeclaredMonthlyIncome())
                .externalCaseId(request.getExternalCaseId())
                .intakeSource(intakeSource)
                .build();
        return toResponse(dossierRepository.save(dossier));
    }

    public DossierResponse getDossierById(String id) {
        return dossierRepository.findById(id)
                .map(this::toResponse)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
    }

    public List<DossierResponse> getDossiersByApplicantId(String applicantId) {
        return dossierRepository.findByApplicantId(applicantId)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<DossierResponse> getDossiersByStatus(String status) {
        return dossierRepository.findByStatusOrderByUpdatedAtDesc(status)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<DossierResponse> getAllDossiers() {
        return dossierRepository.findAllByOrderByUpdatedAtDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    private static final List<String> REVIEW_HISTORY_ACTIONS = List.of("SUBMIT", "REJECT", "APPROVE");

    public DossierReviewDetailResponse getReviewDetail(String id) {
        DossierResponse dossier = getDossierById(id);
        IncomeSummaryResponse incomeSummary = incomeAggregationService.getIncomeSummary(id);
        return DossierReviewDetailResponse.builder()
                .dossier(dossier)
                .incomeSummary(incomeSummary)
                .transactions(statementService.getTransactionsByDossierId(id))
                .reviewHistory(findReviewHistory(id))
                .build();
    }

    public List<ReviewHistoryItemResponse> getReviewHistory(String id) {
        if (!dossierRepository.existsById(id)) {
            throw new ResourceNotFoundException("Dossier not found: " + id);
        }
        return findReviewHistory(id);
    }

    private CalculationResult freezeCalculationSnapshotForSubmit(Dossier dossier) {
        CalculationResult latestCalc = calculationResultRepository
                .findFirstByDossierIdOrderByAnalysisVersionDesc(dossier.getId())
                .orElseThrow(() -> new BusinessValidationException(
                        "Cannot submit dossier: no calculation result found. Please run affordability calculation first."));

        if ("FAILED".equalsIgnoreCase(latestCalc.getStatus())) {
            throw new BusinessValidationException(
                    "Cannot submit dossier: latest calculation result is FAILED. Please recalculate.");
        }

        Long currentVersion = dossier.getVersion() != null ? dossier.getVersion() : 0L;
        if ("STALE".equalsIgnoreCase(latestCalc.getStatus())
                || !Objects.equals(latestCalc.getDossierVersion(), currentVersion)) {
            if ("VALID".equalsIgnoreCase(latestCalc.getStatus())) {
                latestCalc.setStatus("STALE");
                calculationResultRepository.save(latestCalc);
            }
            throw new ResourceConflictException(
                    "Cannot submit dossier: calculation result is STALE (dossierVersion=" + currentVersion
                            + ", calculatedForVersion=" + latestCalc.getDossierVersion()
                            + "). Please recalculate before submitting.");
        }

        if (!"FROZEN".equalsIgnoreCase(latestCalc.getStatus())) {
            latestCalc.setStatus("FROZEN");
            latestCalc.setFrozenAt(OffsetDateTime.now());
            return calculationResultRepository.save(latestCalc);
        }
        return latestCalc;
    }

    private void enforceMakerCheckerSeparation(Dossier dossier, String checkerId) {
        if (dossier.getMakerId() != null && !dossier.getMakerId().isBlank()
                && dossier.getMakerId().trim().equalsIgnoreCase(checkerId)) {
            throw new ForbiddenOperationException(
                    "Maker cannot approve or reject their own dossier (maker_id must differ from checker_id)");
        }
    }

    private void verifyIfMatchVersion(Dossier dossier, String ifMatchHeader, Long expectedVersion) {
        Long headerVersion = parseIfMatchHeader(ifMatchHeader);
        Long targetExpected = headerVersion != null ? headerVersion : expectedVersion;
        if (targetExpected == null) {
            return;
        }
        Long currentVersion = dossier.getVersion() != null ? dossier.getVersion() : 0L;
        if (!Objects.equals(targetExpected, currentVersion)) {
            throw new PreconditionFailedException(
                    "Precondition failed: expected dossier version " + targetExpected
                            + " does not match current version " + currentVersion);
        }
    }

    private Long parseIfMatchHeader(String ifMatchHeader) {
        if (ifMatchHeader == null || ifMatchHeader.isBlank()) {
            return null;
        }
        String normalized = ifMatchHeader.trim();
        if (normalized.startsWith("W/")) {
            normalized = normalized.substring(2).trim();
        }
        if (normalized.startsWith("\"") && normalized.endsWith("\"") && normalized.length() >= 2) {
            normalized = normalized.substring(1, normalized.length() - 1).trim();
        }
        try {
            return Long.parseLong(normalized);
        } catch (NumberFormatException ex) {
            throw new BusinessValidationException("Invalid If-Match header value: " + ifMatchHeader);
        }
    }

    private List<ReviewHistoryItemResponse> findReviewHistory(String dossierId) {
        return auditLogRepository.findByDossierIdAndActionInOrderByCreatedAtDesc(dossierId, REVIEW_HISTORY_ACTIONS)
                .stream()
                .map(log -> ReviewHistoryItemResponse.builder()
                        .action(log.getAction())
                        .actorId(log.getActorId())
                        .actorRole(log.getActorRole())
                        .note(log.getReason())
                        .timestamp(log.getCreatedAt())
                        .build())
                .toList();
    }

    @Transactional
    public DossierResponse submitDossier(String id, String actorId) {
        return submitDossier(id, actorId, null);
    }

    @Transactional
    public DossierResponse submitDossier(String id, String actorId, String ifMatchHeader) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        verifyIfMatchVersion(dossier, ifMatchHeader, null);

        if (!"DRAFT".equalsIgnoreCase(dossier.getStatus())
                && !"REJECTED".equalsIgnoreCase(dossier.getStatus())
                && !"REOPENED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier cannot be submitted from status: " + dossier.getStatus());
        }

        IncomeSummaryResponse summary = incomeAggregationService.getIncomeSummary(id);
        if (summary.getEligibleMonthlyIncome() == null
                || summary.getEligibleMonthlyIncome().compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException(
                    "Dossier must have verified eligible monthly income before submitting for approval");
        }

        CalculationResult frozenCalc = freezeCalculationSnapshotForSubmit(dossier);

        String oldStatus = dossier.getStatus();
        String effectiveMaker = (actorId != null && !actorId.isBlank()) ? actorId.trim() : resolveCurrentMakerId();
        OffsetDateTime now = OffsetDateTime.now();
        dossier.setStatus("PENDING_APPROVAL");
        dossier.setMakerId(effectiveMaker);
        dossier.setSubmittedAt(now);
        dossier.setSubmittedAnalysisVersion(frozenCalc.getAnalysisVersion());
        dossier.setFrozenAt(now);
        dossier.setCheckerComment(null);

        Long workflowInstanceKey = dossierWorkflowService.startApprovalProcess(dossier);
        if (workflowInstanceKey != null) {
            dossier.setWorkflowInstanceKey(workflowInstanceKey);
        }

        Dossier saved = dossierRepository.save(dossier);
        recordAudit(
                saved.getId(),
                "SUBMIT",
                "status",
                oldStatus,
                "PENDING_APPROVAL:v" + frozenCalc.getAnalysisVersion(),
                effectiveMaker,
                "MAKER",
                "Maker submitted dossier for Checker approval (frozen analysis_version="
                        + frozenCalc.getAnalysisVersion() + ")"
        );
        return toResponse(saved);
    }

    @Transactional
    public DossierResponse approveDossier(String id, CheckerDecisionRequest request, String actorId) {
        return approveDossier(id, request, actorId, null);
    }

    @Transactional
    public DossierResponse approveDossier(
            String id,
            CheckerDecisionRequest request,
            String actorId,
            String ifMatchHeader) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        verifyIfMatchVersion(dossier, ifMatchHeader, request != null ? request.getExpectedVersion() : null);

        if (!"PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Only PENDING_APPROVAL dossier can be approved");
        }

        String effectiveChecker = (actorId != null && !actorId.isBlank()) ? actorId.trim() : "checker01";
        enforceMakerCheckerSeparation(dossier, effectiveChecker);

        String comment = (request != null && request.getComment() != null && !request.getComment().isBlank())
                ? request.getComment().trim()
                : "Approved by Checker";

        dossier.setStatus("APPROVED");
        dossier.setCheckerId(effectiveChecker);
        dossier.setReviewedAt(OffsetDateTime.now());
        dossier.setCheckerComment(comment);

        dossierWorkflowService.completeCheckerDecision(dossier, "APPROVED", comment);
        Dossier saved = dossierRepository.save(dossier);

        recordAudit(
                saved.getId(),
                "APPROVE",
                "status",
                "PENDING_APPROVAL",
                "APPROVED",
                effectiveChecker,
                "CHECKER",
                comment
        );
        return toResponse(saved);
    }

    @Transactional
    public DossierResponse rejectDossier(String id, CheckerDecisionRequest request, String actorId) {
        return rejectDossier(id, request, actorId, null);
    }

    @Transactional
    public DossierResponse rejectDossier(
            String id,
            CheckerDecisionRequest request,
            String actorId,
            String ifMatchHeader) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        verifyIfMatchVersion(dossier, ifMatchHeader, request != null ? request.getExpectedVersion() : null);

        if (!"PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Only PENDING_APPROVAL dossier can be rejected");
        }

        String effectiveChecker = (actorId != null && !actorId.isBlank()) ? actorId.trim() : "checker01";
        enforceMakerCheckerSeparation(dossier, effectiveChecker);

        String comment = (request != null && request.getComment() != null) ? request.getComment().trim() : "";
        if (comment.isBlank()) {
            throw new BusinessValidationException("Rejection reason is required");
        }

        dossier.setStatus("REJECTED");
        dossier.setCheckerId(effectiveChecker);
        dossier.setReviewedAt(OffsetDateTime.now());
        dossier.setCheckerComment(comment);

        dossierWorkflowService.completeCheckerDecision(dossier, "REJECTED", comment);
        Dossier saved = dossierRepository.save(dossier);

        recordAudit(
                saved.getId(),
                "REJECT",
                "status",
                "PENDING_APPROVAL",
                "REJECTED",
                effectiveChecker,
                "CHECKER",
                comment
        );
        return toResponse(saved);
    }

    @Transactional
    public DossierResponse processCheckerDecision(
            String id,
            CheckerDecisionPayload payload,
            String actorId,
            String ifMatchHeader) {
        CheckerDecisionRequest request = CheckerDecisionRequest.builder()
                .comment(payload.getComment())
                .expectedVersion(payload.getExpectedVersion())
                .build();
        if ("APPROVED".equalsIgnoreCase(payload.getDecision())) {
            return approveDossier(id, request, actorId, ifMatchHeader);
        }
        if ("REJECTED".equalsIgnoreCase(payload.getDecision())) {
            return rejectDossier(id, request, actorId, ifMatchHeader);
        }
        throw new BusinessValidationException("Unsupported checker decision: " + payload.getDecision());
    }

    @Transactional
    public DossierResponse reopenDossier(
            String id,
            ReopenDossierRequest request,
            String actorId,
            String actorRole,
            String ifMatchHeader) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        verifyIfMatchVersion(dossier, ifMatchHeader, request != null ? request.getExpectedVersion() : null);

        if ("DRAFT".equalsIgnoreCase(dossier.getStatus()) || "REOPENED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier cannot be reopened from status: " + dossier.getStatus());
        }

        String oldStatus = dossier.getStatus();
        String reason = request.getReason().trim();
        dossier.setStatus("REOPENED");
        dossier.setSubmittedAnalysisVersion(null);
        dossier.setFrozenAt(null);

        List<CalculationResult> calcResults =
                calculationResultRepository.findByDossierIdOrderByAnalysisVersionDesc(id);
        List<CalculationResult> invalidated = new java.util.ArrayList<>();
        for (CalculationResult calc : calcResults) {
            if ("VALID".equalsIgnoreCase(calc.getStatus()) || "FROZEN".equalsIgnoreCase(calc.getStatus())) {
                calc.setStatus("STALE");
                invalidated.add(calc);
            }
        }
        if (!invalidated.isEmpty()) {
            calculationResultRepository.saveAll(invalidated);
        }

        Dossier saved = dossierRepository.save(dossier);
        recordAudit(
                saved.getId(),
                "REOPEN",
                "status",
                oldStatus,
                "REOPENED",
                actorId,
                actorRole,
                reason
        );
        return toResponse(saved);
    }

    @Transactional
    public DossierResponse updateStatus(String id, UpdateDossierStatusRequest request) {
        return updateStatus(id, request, null);
    }

    @Transactional
    public DossierResponse updateStatus(String id, UpdateDossierStatusRequest request, String ifMatchHeader) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        verifyIfMatchVersion(dossier, ifMatchHeader, request.getExpectedVersion());
        dossier.setStatus(request.getStatus());
        if (request.getCheckerId() != null) {
            dossier.setCheckerId(request.getCheckerId());
        }
        return toResponse(dossierRepository.save(dossier));
    }

    private String resolveCurrentMakerId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated()) {
            if (auth.getPrincipal() instanceof CustomUserDetails details) {
                return details.getEmployeeId();
            }
            if (auth.getName() != null && !"anonymousUser".equals(auth.getName())) {
                return auth.getName();
            }
        }
        return "maker01";
    }

    private DossierResponse toResponse(Dossier d) {
        return DossierResponse.builder()
                .id(d.getId())
                .applicationId(d.getApplicationId())
                .applicantId(d.getApplicantId())
                .applicantName(d.getApplicantName())
                .bankCode(d.getBankCode())
                .status(d.getStatus())
                .makerId(d.getMakerId())
                .checkerId(d.getCheckerId())
                .analysisDate(d.getAnalysisDate())
                .loanProduct(d.getLoanProduct())
                .requestedAmount(d.getRequestedAmount())
                .requestedTenorMonths(d.getRequestedTenorMonths())
                .proposedInterestRate(d.getProposedInterestRate())
                .monthlyDeclaredLivingExpense(d.getMonthlyDeclaredLivingExpense())
                .declaredMonthlyIncome(d.getDeclaredMonthlyIncome())
                .externalCaseId(d.getExternalCaseId())
                .intakeSource(d.getIntakeSource())
                .submittedAt(d.getSubmittedAt())
                .reviewedAt(d.getReviewedAt())
                .checkerComment(d.getCheckerComment())
                .workflowInstanceKey(d.getWorkflowInstanceKey())
                .submittedAnalysisVersion(d.getSubmittedAnalysisVersion())
                .frozenAt(d.getFrozenAt())
                .version(d.getVersion())
                .createdAt(d.getCreatedAt())
                .updatedAt(d.getUpdatedAt())
                .build();
    }

    private void recordAudit(
            String dossierId,
            String action,
            String fieldName,
            String oldValue,
            String newValue,
            String actorId,
            String actorRole,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName("DOSSIER")
                .entityId(dossierId)
                .action(action)
                .fieldName(fieldName)
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole(actorRole)
                .reason(reason)
                .build();
        auditLogRepository.save(log);
    }
}
