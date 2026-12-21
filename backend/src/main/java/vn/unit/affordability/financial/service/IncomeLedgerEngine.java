package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.enums.CreditClassification;
import vn.unit.affordability.financial.dto.IncomeCreditInput;
import vn.unit.affordability.financial.dto.IncomeLedgerRequest;
import vn.unit.affordability.financial.dto.IncomeLedgerResult;
import vn.unit.affordability.financial.enums.IncomeMonthStatus;
import vn.unit.affordability.financial.enums.IncomeRuleFlag;
import vn.unit.affordability.financial.dto.MatchedEarningGroup;
import vn.unit.affordability.financial.dto.MonthlyIncomeLedgerEntry;
import vn.unit.affordability.financial.dto.PayrollSlipInput;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic Income Processing, Transaction Matching, and 6-Month Income Ledger Engine
 * implementing RFP Section 3 (INC 03..08), Section 2 Pilot limits, KAN-88 p. 2, KAN-89 p. 1,
 * and Jira KAN-112 / KAN-151..153 / KAN-188.
 */
@Component
public class IncomeLedgerEngine {

    public static final int REQUIRED_HISTORY_MONTHS = 6;
    public static final int MAX_PILOT_SALARY_ACCOUNTS = 3;
    public static final int MAX_PILOT_TRANSACTION_ROWS = 3000;
    public static final String CORE_CURRENCY = "VND";

    public IncomeLedgerResult buildLedger(IncomeLedgerRequest request) {
        if (request == null || request.getAnalysisDate() == null) {
            return IncomeLedgerResult.builder()
                    .sixMonthWindow(List.of())
                    .monthlyEntries(List.of())
                    .boundaryCredits(List.of())
                    .projectedLowestSixIncome(null)
                    .ledgerReady(false)
                    .flags(EnumSet.of(IncomeRuleFlag.INVALID_AMOUNT_OR_DATE))
                    .blockingReasons(List.of("Income ledger request and analysisDate are required"))
                    .build();
        }

        LocalDate analysisDate = request.getAnalysisDate();
        YearMonth analysisMonth = YearMonth.from(analysisDate);
        List<YearMonth> sixMonthWindow = computeSixCompleteMonths(analysisMonth);
        Set<YearMonth> windowSet = new HashSet<>(sixMonthWindow);

        Set<IncomeRuleFlag> globalFlags = EnumSet.noneOf(IncomeRuleFlag.class);
        List<String> blockingReasons = new ArrayList<>();

        List<IncomeCreditInput> rawCredits = request.getCredits() != null ? request.getCredits() : List.of();
        List<PayrollSlipInput> rawPayrolls = request.getPayrollSlips() != null ? request.getPayrollSlips() : List.of();
        BigDecimal minConfidence = request.getMinConfidenceThreshold() != null
                ? request.getMinConfidenceThreshold() : new BigDecimal("0.85");
        BigDecimal tolerance = request.getMatchToleranceVnd() != null
                ? request.getMatchToleranceVnd() : BigDecimal.ZERO;

        // 1. Pilot limits: max 3,000 rows & max 3 salary accounts (RFP p. 5, KAN-88 p. 2)
        if (rawCredits.size() > MAX_PILOT_TRANSACTION_ROWS) {
            globalFlags.add(IncomeRuleFlag.EXCEEDS_PILOT_TRANSACTION_LIMIT);
            blockingReasons.add("Transaction count (" + rawCredits.size()
                    + ") exceeds pilot limit of " + MAX_PILOT_TRANSACTION_ROWS + "; hold without truncating");
        }

        Set<String> distinctAccounts = new HashSet<>();
        for (IncomeCreditInput c : rawCredits) {
            if (c != null && c.getAccountId() != null && !c.getAccountId().isBlank()) {
                distinctAccounts.add(c.getAccountId().trim());
            }
        }
        if (distinctAccounts.size() > MAX_PILOT_SALARY_ACCOUNTS) {
            globalFlags.add(IncomeRuleFlag.EXCEEDS_PILOT_ACCOUNT_LIMIT);
            blockingReasons.add("Salary account count (" + distinctAccounts.size()
                    + ") exceeds pilot limit of " + MAX_PILOT_SALARY_ACCOUNTS + "; hold without truncating");
        }

        // 2. Deduplicate credits by durable transactionKey and bucket by historical vs boundary vs future
        Set<String> seenTxKeys = new HashSet<>();
        Map<YearMonth, List<IncomeCreditInput>> creditsByMonth = new HashMap<>();
        List<IncomeCreditInput> boundaryCredits = new ArrayList<>();

        for (IncomeCreditInput credit : rawCredits) {
            if (credit == null) {
                continue;
            }
            if (credit.getTransactionKey() != null && !credit.getTransactionKey().isBlank()) {
                if (!seenTxKeys.add(credit.getTransactionKey().trim())) {
                    globalFlags.add(IncomeRuleFlag.DUPLICATE_TRANSACTION_KEY);
                    blockingReasons.add("Duplicate transactionKey detected: " + credit.getTransactionKey());
                    continue;
                }
            }
            if (credit.getCurrency() == null || !CORE_CURRENCY.equalsIgnoreCase(credit.getCurrency().trim())) {
                globalFlags.add(IncomeRuleFlag.OUT_OF_SCOPE_CURRENCY);
                blockingReasons.add("Non-VND credit currency: " + credit.getCurrency());
                continue;
            }
            if (credit.getAmount() == null || credit.getAmount().compareTo(BigDecimal.ZERO) < 0
                    || credit.getReceiptDate() == null) {
                globalFlags.add(IncomeRuleFlag.INVALID_AMOUNT_OR_DATE);
                blockingReasons.add("Credit " + credit.getTransactionKey() + " has invalid amount or missing receiptDate");
                continue;
            }

            // Future credits after analysisDate remain unknown and are excluded (INC 06)
            if (credit.getReceiptDate().isAfter(analysisDate)) {
                globalFlags.add(IncomeRuleFlag.FUTURE_CREDIT_IGNORED);
                continue;
            }

            YearMonth targetPeriod = credit.getEarningPeriod() != null
                    ? credit.getEarningPeriod()
                    : YearMonth.from(credit.getReceiptDate());

            if (targetPeriod.equals(analysisMonth)) {
                boundaryCredits.add(credit);
            } else if (windowSet.contains(targetPeriod)) {
                creditsByMonth.computeIfAbsent(targetPeriod, k -> new ArrayList<>()).add(credit);
            }
        }

        // 3. Deduplicate payroll slips by durable payrollKey and index by earning period
        Set<String> seenPayrollKeys = new HashSet<>();
        Map<YearMonth, List<PayrollSlipInput>> payrollsByMonth = new HashMap<>();

        for (PayrollSlipInput slip : rawPayrolls) {
            if (slip == null) {
                continue;
            }
            if (slip.getPayrollKey() != null && !slip.getPayrollKey().isBlank()) {
                if (!seenPayrollKeys.add(slip.getPayrollKey().trim())) {
                    globalFlags.add(IncomeRuleFlag.DUPLICATE_PAYROLL_KEY);
                    blockingReasons.add("Duplicate payrollKey detected: " + slip.getPayrollKey());
                    continue;
                }
            }
            if (slip.getCurrency() != null && !CORE_CURRENCY.equalsIgnoreCase(slip.getCurrency().trim())) {
                globalFlags.add(IncomeRuleFlag.OUT_OF_SCOPE_CURRENCY);
                blockingReasons.add("Non-VND payroll currency: " + slip.getCurrency());
                continue;
            }
            if (slip.getEarningPeriod() != null && windowSet.contains(slip.getEarningPeriod())) {
                payrollsByMonth.computeIfAbsent(slip.getEarningPeriod(), k -> new ArrayList<>()).add(slip);
            }
        }

        // 4. Build monthly ledger entries for all 6 complete calendar months (INC 07)
        List<MonthlyIncomeLedgerEntry> monthlyEntries = new ArrayList<>(REQUIRED_HISTORY_MONTHS);
        boolean allMonthsComplete = true;
        BigDecimal lowestSix = null;

        for (YearMonth month : sixMonthWindow) {
            List<IncomeCreditInput> monthCredits = creditsByMonth.getOrDefault(month, List.of());
            List<PayrollSlipInput> monthPayrolls = payrollsByMonth.getOrDefault(month, List.of());

            MonthlyIncomeLedgerEntry entry = evaluateMonth(
                    month, monthCredits, monthPayrolls, minConfidence, tolerance);
            monthlyEntries.add(entry);
            globalFlags.addAll(entry.getFlags());

            if (entry.getStatus() != IncomeMonthStatus.COMPLETE) {
                allMonthsComplete = false;
                blockingReasons.add("Month " + month + " is " + entry.getStatus() + ": " + entry.getFlags());
            } else if (entry.getPreDebtNetIncome() != null) {
                if (lowestSix == null || entry.getPreDebtNetIncome().compareTo(lowestSix) < 0) {
                    lowestSix = entry.getPreDebtNetIncome();
                }
            }
        }

        boolean ledgerReady = allMonthsComplete && blockingReasons.isEmpty();
        BigDecimal projectedIncome = ledgerReady ? lowestSix : null;

        return IncomeLedgerResult.builder()
                .sixMonthWindow(Collections.unmodifiableList(sixMonthWindow))
                .monthlyEntries(Collections.unmodifiableList(monthlyEntries))
                .boundaryCredits(Collections.unmodifiableList(boundaryCredits))
                .projectedLowestSixIncome(projectedIncome)
                .ledgerReady(ledgerReady)
                .flags(Collections.unmodifiableSet(globalFlags))
                .blockingReasons(Collections.unmodifiableList(blockingReasons))
                .build();
    }

    private MonthlyIncomeLedgerEntry evaluateMonth(
            YearMonth month,
            List<IncomeCreditInput> credits,
            List<PayrollSlipInput> payrolls,
            BigDecimal minConfidence,
            BigDecimal tolerance) {

        Set<IncomeRuleFlag> flags = EnumSet.noneOf(IncomeRuleFlag.class);
        List<String> exclusionReasons = new ArrayList<>();
        List<MatchedEarningGroup> matchedGroups = new ArrayList<>();

        if (credits.isEmpty() && payrolls.isEmpty()) {
            flags.add(IncomeRuleFlag.MISSING_HISTORICAL_MONTH);
            return MonthlyIncomeLedgerEntry.builder()
                    .month(month)
                    .observedTotal(BigDecimal.ZERO)
                    .acceptedSalary(BigDecimal.ZERO)
                    .verifiedPayrollLoanDeduction(BigDecimal.ZERO)
                    .preDebtNetIncome(null)
                    .excludedTotal(BigDecimal.ZERO)
                    .exclusionReasons(List.of("Missing income evidence for historical month " + month))
                    .matchedGroups(List.of())
                    .status(IncomeMonthStatus.MISSING_UNKNOWN)
                    .flags(Collections.unmodifiableSet(flags))
                    .build();
        }

        BigDecimal observedTotal = BigDecimal.ZERO;
        BigDecimal excludedTotal = BigDecimal.ZERO;
        BigDecimal acceptedAdmittedNonSalary = BigDecimal.ZERO;
        List<IncomeCreditInput> salaryCandidates = new ArrayList<>();

        for (IncomeCreditInput credit : credits) {
            observedTotal = observedTotal.add(credit.getAmount());

            // Low confidence OCR remains unresolved until staff verifies (INC 04)
            if (!credit.isVerifiedByStaff()
                    && credit.getExtractionConfidence() != null
                    && credit.getExtractionConfidence().compareTo(minConfidence) < 0) {
                flags.add(IncomeRuleFlag.LOW_CONFIDENCE_OCR_UNRESOLVED);
                continue;
            }

            CreditClassification cls = credit.getClassification();
            if (cls == null || cls == CreditClassification.UNKNOWN) {
                flags.add(IncomeRuleFlag.UNKNOWN_CREDIT_REQUIRES_REVIEW);
                continue;
            }

            switch (cls) {
                case SALARY_CANDIDATE -> salaryCandidates.add(credit);
                case INTERNAL_TRANSFER, BORROWING, REVERSAL -> {
                    excludedTotal = excludedTotal.add(credit.getAmount());
                    exclusionReasons.add(buildExclusionNote(credit, "Excluded non-salary " + cls));
                }
                case VARIABLE_PAY, BONUS_13TH_MONTH, ALLOWANCE, REIMBURSEMENT -> {
                    if (credit.isAdmittedByApprovedRule() && credit.isVerifiedByStaff()) {
                        acceptedAdmittedNonSalary = acceptedAdmittedNonSalary.add(credit.getAmount());
                    } else {
                        excludedTotal = excludedTotal.add(credit.getAmount());
                        exclusionReasons.add(buildExclusionNote(credit, "Excluded by core default (" + cls + ")"));
                    }
                }
            }
        }

        BigDecimal salaryCreditSum = salaryCandidates.stream()
                .map(IncomeCreditInput::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        List<String> salaryTxKeys = salaryCandidates.stream()
                .map(IncomeCreditInput::getTransactionKey)
                .toList();

        BigDecimal acceptedSalary = BigDecimal.ZERO;
        BigDecimal verifiedDeduction = BigDecimal.ZERO;

        // Reconcile salary credits against payroll slips for this period (INC 06, KAN-88 p. 2)
        if (payrolls.isEmpty()) {
            if (salaryCandidates.isEmpty()) {
                flags.add(IncomeRuleFlag.MISSING_HISTORICAL_MONTH);
            } else {
                // Bank salary credits exist without payroll slip: accept only if all candidates are staff-verified
                boolean allVerified = salaryCandidates.stream().allMatch(IncomeCreditInput::isVerifiedByStaff);
                if (!allVerified) {
                    flags.add(IncomeRuleFlag.AMBIGUOUS_PAYROLL_MATCH);
                } else {
                    acceptedSalary = salaryCreditSum.add(acceptedAdmittedNonSalary);
                    matchedGroups.add(MatchedEarningGroup.builder()
                            .earningPeriod(month)
                            .payrollKey(null)
                            .transactionKeys(salaryTxKeys)
                            .acceptedCreditTotal(salaryCreditSum)
                            .payrollNetPay(null)
                            .verifiedPayrollLoanDeduction(BigDecimal.ZERO)
                            .reconciled(true)
                            .note("Staff-verified salary credits without separate payroll slip")
                            .build());
                }
            }
        } else if (payrolls.size() == 1) {
            PayrollSlipInput slip = payrolls.get(0);
            if (salaryCandidates.isEmpty()) {
                flags.add(IncomeRuleFlag.UNMATCHED_PAYROLL_RECORD);
            } else if (slip.getNetPayAmount() == null) {
                flags.add(IncomeRuleFlag.AMBIGUOUS_PAYROLL_MATCH);
            } else {
                BigDecimal diff = salaryCreditSum.subtract(slip.getNetPayAmount()).abs();
                if (diff.compareTo(tolerance) <= 0) {
                    acceptedSalary = salaryCreditSum.add(acceptedAdmittedNonSalary);
                    verifiedDeduction = slip.getVerifiedPayrollLoanDeduction() != null
                            ? slip.getVerifiedPayrollLoanDeduction() : BigDecimal.ZERO;
                    matchedGroups.add(MatchedEarningGroup.builder()
                            .earningPeriod(month)
                            .payrollKey(slip.getPayrollKey())
                            .transactionKeys(salaryTxKeys)
                            .acceptedCreditTotal(salaryCreditSum)
                            .payrollNetPay(slip.getNetPayAmount())
                            .verifiedPayrollLoanDeduction(verifiedDeduction)
                            .reconciled(true)
                            .note("Reconciled " + salaryCandidates.size() + " salary credit(s) with payroll slip")
                            .build());
                } else {
                    flags.add(IncomeRuleFlag.AMBIGUOUS_PAYROLL_MATCH);
                    matchedGroups.add(MatchedEarningGroup.builder()
                            .earningPeriod(month)
                            .payrollKey(slip.getPayrollKey())
                            .transactionKeys(salaryTxKeys)
                            .acceptedCreditTotal(salaryCreditSum)
                            .payrollNetPay(slip.getNetPayAmount())
                            .verifiedPayrollLoanDeduction(BigDecimal.ZERO)
                            .reconciled(false)
                            .note("Mismatch between salary credits (" + salaryCreditSum
                                    + ") and payroll net pay (" + slip.getNetPayAmount() + ")")
                            .build());
                }
            }
        } else {
            // Multiple payroll slips in same month require staff reconciliation if totals do not match cleanly
            BigDecimal totalPayrollNet = payrolls.stream()
                    .map(p -> p.getNetPayAmount() != null ? p.getNetPayAmount() : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal diff = salaryCreditSum.subtract(totalPayrollNet).abs();
            if (!salaryCandidates.isEmpty() && diff.compareTo(tolerance) <= 0) {
                acceptedSalary = salaryCreditSum.add(acceptedAdmittedNonSalary);
                verifiedDeduction = payrolls.stream()
                        .map(p -> p.getVerifiedPayrollLoanDeduction() != null
                                ? p.getVerifiedPayrollLoanDeduction() : BigDecimal.ZERO)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
                matchedGroups.add(MatchedEarningGroup.builder()
                        .earningPeriod(month)
                        .payrollKey(payrolls.stream().map(PayrollSlipInput::getPayrollKey).reduce((a, b) -> a + "," + b).orElse(null))
                        .transactionKeys(salaryTxKeys)
                        .acceptedCreditTotal(salaryCreditSum)
                        .payrollNetPay(totalPayrollNet)
                        .verifiedPayrollLoanDeduction(verifiedDeduction)
                        .reconciled(true)
                        .note("Reconciled combined payroll slips with bank credits")
                        .build());
            } else {
                flags.add(IncomeRuleFlag.AMBIGUOUS_PAYROLL_MATCH);
            }
        }

        IncomeMonthStatus status;
        if (flags.contains(IncomeRuleFlag.MISSING_HISTORICAL_MONTH)) {
            status = IncomeMonthStatus.MISSING_UNKNOWN;
        } else if (!flags.isEmpty()) {
            status = IncomeMonthStatus.NEEDS_REVIEW;
        } else {
            status = IncomeMonthStatus.COMPLETE;
        }

        BigDecimal preDebtNetIncome = status == IncomeMonthStatus.COMPLETE
                ? acceptedSalary.add(verifiedDeduction)
                : null;

        return MonthlyIncomeLedgerEntry.builder()
                .month(month)
                .observedTotal(observedTotal)
                .acceptedSalary(acceptedSalary)
                .verifiedPayrollLoanDeduction(verifiedDeduction)
                .preDebtNetIncome(preDebtNetIncome)
                .excludedTotal(excludedTotal)
                .exclusionReasons(Collections.unmodifiableList(exclusionReasons))
                .matchedGroups(Collections.unmodifiableList(matchedGroups))
                .status(status)
                .flags(Collections.unmodifiableSet(flags))
                .build();
    }

    private List<YearMonth> computeSixCompleteMonths(YearMonth analysisMonth) {
        List<YearMonth> months = new ArrayList<>(REQUIRED_HISTORY_MONTHS);
        for (int offset = REQUIRED_HISTORY_MONTHS; offset >= 1; offset--) {
            months.add(analysisMonth.minusMonths(offset));
        }
        return months;
    }

    private String buildExclusionNote(IncomeCreditInput credit, String defaultReason) {
        String custom = (credit.getExclusionOrDecisionReason() != null && !credit.getExclusionOrDecisionReason().isBlank())
                ? credit.getExclusionOrDecisionReason() : defaultReason;
        return credit.getTransactionKey() + " (" + credit.getAmount() + " VND): " + custom;
    }
}
