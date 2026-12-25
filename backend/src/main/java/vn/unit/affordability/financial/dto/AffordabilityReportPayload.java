package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import vn.unit.affordability.shared.audit.dto.AuditLogResponse;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class AffordabilityReportPayload {

    private String reportId;
    private String mode;
    private String format;
    private OffsetDateTime generatedAt;
    private String dossierId;
    private String applicationId;
    private String dossierStatus;
    private String bankCode;
    private Long dossierVersion;
    private Integer submittedAnalysisVersion;
    private OffsetDateTime frozenAt;
    private String policyVersionCode;
    private Integer analysisVersion;
    private String calculationStatus;
    private String policyOutcome;
    private BigDecimal eligibleMonthlyIncome;
    private Integer verifiedMonths;
    private BigDecimal totalMonthlyExpenses;
    private BigDecimal totalMonthlyDebtPayments;
    private BigDecimal totalPayrollDeductions;
    private BigDecimal totalMonthlyObligations;
    private List<ScenarioDetailResponse> scenarios;
    private List<AuditLogResponse> auditLogs;
}
