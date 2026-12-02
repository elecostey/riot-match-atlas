"""
Carry a public error message and HTTP status from backend code to routes.
"""


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
