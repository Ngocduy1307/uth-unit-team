package vn.unit.affordability.financial.dto;

import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * End-to-end input contract combining normalized Data/AI income credits, payroll slips,
 * reviewed expenses, consolidated debt register, repayment schedule P, and versioned policy
 * (Jira KAN-221 / KAN-362..365).
 */
@Value
@Jacksonized
@Builder(toBuilder = true)
public class FullAffordabilityEvaluationRequest {

    String dossierId;
    Integer requestedAnalysisVersion;
    LocalDate analysisDate;
    String currency;
    Integer proposedTermMonths;
    PolicyParameters policy;

    List<YearMonth> forecastMonths;
    Integer maxLiabilityEvidenceAgeDays;
    Integer salaryReceiptDayOfMonth;

    List<IncomeCreditInput> incomeCredits;
    List<PayrollSlipInput> payrollSlips;
    List<ExpenseItemInput> expenses;
    List<DebtRegisterItemInput> debtRegister;
    List<PayrollDeductionInput> payrollDeductions;
    RepaymentScheduleInput repaymentSchedule;

    String actorId;
    String changeReason;
}
