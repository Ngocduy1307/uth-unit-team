package vn.unit.affordability.financial.orchestration;

import lombok.Builder;
import lombok.Value;
import vn.unit.affordability.financial.engine.PolicyParameters;
import vn.unit.affordability.financial.income.IncomeCreditInput;
import vn.unit.affordability.financial.income.PayrollSlipInput;
import vn.unit.affordability.financial.validator.DebtRegisterItemInput;
import vn.unit.affordability.financial.validator.ExpenseItemInput;
import vn.unit.affordability.financial.validator.PayrollDeductionInput;
import vn.unit.affordability.financial.validator.RepaymentScheduleInput;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * End-to-end input contract combining normalized Data/AI income credits, payroll slips,
 * reviewed expenses, consolidated debt register, repayment schedule P, and versioned policy
 * (Jira KAN-221 / KAN-362..365).
 */
@Value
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
