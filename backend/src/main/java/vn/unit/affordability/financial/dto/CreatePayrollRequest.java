package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CreatePayrollRequest {

    @NotBlank(message = "Employer name is required")
    @Size(max = 255)
    private String employerName;

    @NotBlank(message = "Pay period (YYYY-MM) is required")
    @Pattern(regexp = "^\\d{4}-(0[1-9]|1[0-2])$", message = "payPeriod must match YYYY-MM")
    private String payPeriod;

    private LocalDate payDate;

    @DecimalMin(value = "0.00", message = "grossSalary must be >= 0")
    private BigDecimal grossSalary;

    @NotNull(message = "Net salary is required")
    @DecimalMin(value = "0.01", message = "netSalary must be greater than 0")
    private BigDecimal netSalary;

    @DecimalMin(value = "0.00", message = "allowances must be >= 0")
    private BigDecimal allowances;

    @DecimalMin(value = "0.00", message = "deductions must be >= 0")
    private BigDecimal deductions;

    @Size(max = 32)
    private String source;

    @Size(max = 36)
    private String evidenceId;

    @Size(max = 500)
    private String notes;
}
