package vn.unit.affordability.shared.security.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CreateAdminUserRequest {

    @NotBlank(message = "employeeId is required")
    @JsonAlias("username")
    private String employeeId;

    @NotBlank(message = "password is required")
    @Size(min = 6, message = "password must be at least 6 characters")
    private String password;

    @NotBlank(message = "fullName is required")
    private String fullName;

    @Email(message = "email must be valid")
    private String email;

    @NotBlank(message = "role is required")
    private String role;

    private Boolean isActive;
}
